/**
 * BottomBar — the composer footer (wave 7: two controls only):
 *
 *   [1 234 / 32 768]                 ( 🗑 )  [ Send rich message ▾ ➤ ]
 *
 * The trash clears the message. The wide send pill sends in the current
 * mode; its chevron half (or long-press / right-click) opens the send-mode
 * menu — rich message, draft or edit, plus schedule and presets. The insert
 * palette wand moved out: the floating context dock is now the single
 * formatting surface, and its empty-state menu covers inserts.
 *
 * @module components/BottomBar
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Popover from './Popover.jsx';
import Sheet from './Sheet.jsx';
import { MAX_CHARS } from '../lib/constants.js';
import { CheckIcon, ChevronDownIcon, CloudIcon, PencilIcon, SendIcon, TrashIcon } from './Icons.jsx';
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
  charCount,
  usage,
  mode,
  onModeChange,
  sending,
  onSend,
  onClear,
  onOpenSchedule,
  onApplyPreset,
}) {
  const { t } = useI18n();
  const [sendMenuOpen, setSendMenuOpen] = useState(false);
  const [sendMenuAsSheet, setSendMenuAsSheet] = useState(false);
  const openSendMenu = useCallback(() => {
    setSendMenuAsSheet(typeof window !== 'undefined' && window.innerWidth <= 640);
    setSendMenuOpen(true);
  }, []);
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

      <div className="bb-actions">
        <button
          type="button"
          className="bb-btn"
          title={t('bottom.clear')}
          aria-label={t('bottom.clear')}
          onClick={onClear}
        >
          <TrashIcon size={20} />
        </button>

        <div className="bb-send-pill" ref={sendRef}>
        <button
          type="button"
          className="bb-send-main"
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
          <span className="bb-send-label">{t(modeLabel.i18nKey)}</span>
          <SendIcon size={19} />
        </button>
          <button
            type="button"
            className="bb-send-mode"
            aria-haspopup="menu"
            aria-expanded={sendMenuOpen}
            aria-label={t('send.chooseMode')}
            title={t('send.chooseMode')}
            disabled={sending}
            onClick={() => (sendMenuOpen ? setSendMenuOpen(false) : openSendMenu())}
          >
            <ChevronDownIcon size={16} />
          </button>
        </div>
      </div>

      <div className="bb-spacer bb-spacer-end" aria-hidden="true" />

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
