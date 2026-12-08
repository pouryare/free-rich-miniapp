/**
 * BottomBar — the composer footer from the reference UI:
 *
 *   ( ✦A )                        1 234 / 32 768   ( 🗑 )  ( ➤ )
 *
 * The wand opens the insert palette, the trash clears the message and the
 * salmon circle sends. The mode pill sits in the middle-right; tapping it
 * (or long-pressing the send button, or right-clicking it) opens the
 * send-mode menu — rich message, draft or edit.
 *
 * @module components/BottomBar
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Popover from './Popover.jsx';
import Sheet from './Sheet.jsx';
import InsertPalette from './InsertPalette.jsx';
import { MAX_CHARS } from '../lib/constants.js';
import { CheckIcon, ChevronDownIcon, CloudIcon, PencilIcon, SendIcon, TrashIcon, WandIcon } from './Icons.jsx';
import { isActionEnabled } from '../editor/editor-actions.js';
import { createPresetStore, listPresets } from '../editor/presets.js';
import { useI18n } from '../i18n/index.js';

const MODES = [
  { id: 'rich', i18nKey: 'send.rich', Icon: SendIcon },
  { id: 'draft', i18nKey: 'send.draft', Icon: CloudIcon },
  { id: 'edit', i18nKey: 'send.edit', Icon: PencilIcon },
];

const LONG_PRESS_MS = 500;

/**
 * @param {{
 *   editor: object|null,
 *   ctx: object,
 *   charCount: number,
 *   mode: string,
 *   onModeChange: (mode: string) => void,
 *   sending: boolean,
 *   onSend: () => void,
 *   onClear: () => void,
 *   onOpenSchedule?: () => void,
 *   onApplyPreset?: (preset: object) => void,
 * }} props
 */
export default function BottomBar({
  editor,
  ctx,
  charCount,
  stats,
  usage,
  mode,
  onModeChange,
  sending,
  onSend,
  onClear,
  onOpenSchedule,
  onApplyPreset,
  onPaletteRef,
}) {
  const { t } = useI18n();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sendMenuOpen, setSendMenuOpen] = useState(false);
  const [sendMenuAsSheet, setSendMenuAsSheet] = useState(false);
  const openSendMenu = useCallback(() => {
    setSendMenuAsSheet(typeof window !== 'undefined' && window.innerWidth <= 640);
    setSendMenuOpen(true);
  }, []);
  const wandRef = useRef(null);
  const sendRef = useRef(null);
  const longPressTimerRef = useRef(null);
  const longPressedRef = useRef(false);

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearLongPress, [clearLongPress]);

  const onSendPointerDown = useCallback(() => {
    longPressedRef.current = false;
    clearLongPress();
    longPressTimerRef.current = setTimeout(() => {
      longPressedRef.current = true;
      setSendMenuAsSheet(typeof window !== 'undefined' && window.innerWidth <= 640);
      setSendMenuOpen(true);
    }, LONG_PRESS_MS);
  }, [clearLongPress]);

  const onSendClick = useCallback(() => {
    if (longPressedRef.current) {
      longPressedRef.current = false;
      return;
    }
    onSend();
  }, [onSend]);

  const runAction = useCallback(
    (action) => {
      setPaletteOpen(false);
      if (!editor) return;
      // A table cell takes plain text only.
      if (!isActionEnabled(action, editor)) {
        ctx.notify('toast.tableCellPlainText', 'info');
        return;
      }
      Promise.resolve(action.run(editor, ctx)).catch(() =>
        ctx.notify('toast.networkError', 'error'),
      );
    },
    [editor, ctx],
  );

  useEffect(() => {
    if (onPaletteRef) onPaletteRef(() => setPaletteOpen(true));
  }, [onPaletteRef]);

  const over = usage ? !!usage.over : charCount > MAX_CHARS;
  const modeLabel = MODES.find((m) => m.id === mode);

  const presets = onApplyPreset ? listPresets(createPresetStore()) : [];

  const sendMenuContent = (
    <div className="menu-list">
      <div className="menu-title">{t('send.menuTitle')}</div>
      {MODES.map((item) => (
        <button
          key={item.id}
          type="button"
          className={`menu-item${item.id === mode ? ' active' : ''}`}
          onClick={() => {
            onModeChange(item.id);
            setSendMenuOpen(false);
          }}
        >
          <span className="menu-label">{t(item.i18nKey)}</span>
          {item.id === mode && (
            <span className="menu-check">
              <CheckIcon size={15} />
            </span>
          )}
        </button>
      ))}
      {onOpenSchedule && (
        <>
          <div className="menu-sep" role="separator" />
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setSendMenuOpen(false);
              onOpenSchedule();
            }}
          >
            <span className="menu-label">{t('send.scheduleAction')}</span>
          </button>
        </>
      )}
      {presets.length > 0 && (
        <>
          <div className="menu-sep" role="separator" />
          <div className="menu-title">{t('tools.presets')}</div>
          {presets.map((preset) => (
            <button
              key={preset.name}
              type="button"
              className="menu-item"
              onClick={() => {
                setSendMenuOpen(false);
                onApplyPreset(preset);
              }}
            >
              <span className="menu-label">{preset.name}{preset.chatId ? `: ${preset.chatId}` : ''}</span>
            </button>
          ))}
        </>
      )}
    </div>
  );

  return (
    <div className="bottombar">
      <button
        ref={wandRef}
        type="button"
        className={`bb-btn${paletteOpen ? ' active' : ''}`}
        title={t('bottom.palette')}
        aria-label={t('bottom.palette')}
        onClick={() => setPaletteOpen((v) => !v)}
      >
        <WandIcon size={20} />
      </button>

      <div className="bb-spacer">
        {/* Plain counter intentionally absent: the chars meter below shows
            value + progress bar once usage crosses 80% (see limitUsage). */}
        {usage && charCount > 0 && (usage.chars.visible || usage.blocks.visible || usage.media.visible) && (
          <span className="bb-meters" aria-label={t('meters.title')}>
            {usage.chars.visible && (
              <span className={`bb-meter${usage.chars.over ? ' over' : ''}`} title={t('meters.chars')}>
                <span className="bb-meter-label">{t('meters.charsShort')}</span>
                <span className="bb-meter-bar"><span style={{ width: `${Math.round(usage.chars.ratio * 100)}%` }} /></span>
                <span>{usage.chars.value.toLocaleString()}/{usage.chars.max.toLocaleString()}</span>
              </span>
            )}
            {usage.blocks.visible && (
              <span className={`bb-meter${usage.blocks.over ? ' over' : ''}`} title={t('meters.blocks')}>
                <span className="bb-meter-label">{t('meters.blocksShort')}</span>
                <span className="bb-meter-bar"><span style={{ width: `${Math.round(usage.blocks.ratio * 100)}%` }} /></span>
                <span>{usage.blocks.value}/{usage.blocks.max}</span>
              </span>
            )}
            {usage.media.visible && (
              <span className={`bb-meter${usage.media.over ? ' over' : ''}`} title={t('meters.media')}>
                <span className="bb-meter-label">{t('meters.mediaShort')}</span>
                <span className="bb-meter-bar"><span style={{ width: `${Math.round(usage.media.ratio * 100)}%` }} /></span>
                <span>{usage.media.value}/{usage.media.max}</span>
              </span>
            )}
          </span>
        )}
      </div>

      <button
        type="button"
        className="bb-mode-btn bb-mode-btn-right"
        aria-haspopup="menu"
        aria-expanded={sendMenuOpen}
        aria-label={t('send.chooseMode')}
        title={t('send.chooseMode')}
        onClick={() => (sendMenuOpen ? setSendMenuOpen(false) : openSendMenu())}
      >
        {modeLabel.Icon && <modeLabel.Icon size={14} />}
        <span>{t(modeLabel.i18nKey)}</span>
        <ChevronDownIcon size={14} />
      </button>

      <button
        type="button"
        className="bb-btn"
        title={t('bottom.clear')}
        aria-label={t('bottom.clear')}
        onClick={onClear}
      >
        <TrashIcon size={20} />
      </button>

      <button
        ref={sendRef}
        type="button"
        className="bb-send"
        title={`${t('bottom.send')} — Ctrl+Enter`}
        aria-label={t('bottom.send')}
        disabled={sending || over}
        onClick={onSendClick}
        onPointerDown={onSendPointerDown}
        onPointerUp={clearLongPress}
        onPointerLeave={clearLongPress}
        onPointerCancel={clearLongPress}
        onContextMenu={(event) => {
          event.preventDefault();
          openSendMenu();
        }}
      >
        <SendIcon size={21} />
      </button>

      <Popover
        open={paletteOpen}
        anchorEl={wandRef.current}
        align="start"
        placement="top"
        onClose={() => setPaletteOpen(false)}
        className="popover-palette"
      >
        <InsertPalette editor={editor} onRun={runAction} />
      </Popover>

      {sendMenuAsSheet ? (
        <Sheet open={sendMenuOpen} onClose={() => setSendMenuOpen(false)} title={t('send.menuTitle')}>
          <div className="sheet-body">{sendMenuContent}</div>
        </Sheet>
      ) : (
        <Popover
          open={sendMenuOpen}
          anchorEl={sendRef.current}
          align="end"
          placement="top"
          onClose={() => setSendMenuOpen(false)}
        >
          {sendMenuContent}
        </Popover>
      )}
    </div>
  );
}
