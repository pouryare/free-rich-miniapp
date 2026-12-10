/**
 * SelectionBubble — floating formatting toolbar for text selections.
 * Wave 5: renders from the shared action registry (editor-actions.js) so the
 * bubble, toolbar, palette, and context dock never drift apart. Every mark
 * shows an active state; "More" expands block conversions (heading levels
 * flattened). Suppressed inside table cells, where only plain text survives,
 * and whenever the parent passes `suppress` (Phase 3 context dock owns the
 * selection state then).
 *
 * Buttons preventDefault on mousedown so the live selection is never lost
 * before the action runs; actions re-focus via chain().focus().
 */
import { useRef, useState } from 'react';
import { BubbleMenu } from '@tiptap/react';
import {
  FORMAT_ACTIONS,
  TEXT_STYLE_ACTIONS,
  EXTRA_ACTIONS,
  insertLink,
  isActionActive,
  isActionEnabled,
  isInTableCell,
} from '../editor/editor-actions.js';
import { useI18n } from '../i18n/index.js';

const CODE_ACTION = EXTRA_ACTIONS.find((a) => a.id === 'code');
const CLEAR_ACTION = EXTRA_ACTIONS.find((a) => a.id === 'clearFormat');

/** Block conversions for the "More" row: text styles with heading children flattened. */
function blockActions() {
  const out = [];
  for (const action of TEXT_STYLE_ACTIONS) {
    if (action.children) out.push(...action.children);
    else out.push(action);
  }
  return out;
}

/**
 * Single registry chip: prevents selection loss, notifies on failure.
 * When `onLongPress` is set (context dock pins), holding the chip for
 * LONG_PRESS_MS fires it instead of running the action on release — a
 * quick tap still runs the action exactly once.
 */
export const LONG_PRESS_MS = 600;

export function ActionChip({ action, editor, ctx, glyph, onAction, onLongPress, onRestore, pinned = false, showLabel = false }) {
  const { t } = useI18n();
  const Icon = action.icon;
  const active = isActionActive(action, editor, ctx);
  const timerRef = useRef(null);
  const longPressedRef = useRef(false);

  const clearTimer = () => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
  };

  const run = () => {
    if (onRestore) onRestore();
    Promise.resolve(action.run(editor, ctx)).catch(() => ctx.notify('toast.networkError', 'error'));
    if (onAction) onAction(action);
  };

  return (
    <button
      type="button"
      className={`sb-btn${active ? ' active' : ''}${pinned ? ' pinned' : ''}${showLabel ? ' labeled' : ''}`}
      title={t(action.i18nKey)}
      aria-label={t(action.i18nKey)}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={onLongPress ? () => {
        longPressedRef.current = false;
        clearTimer();
        timerRef.current = setTimeout(() => {
          longPressedRef.current = true;
          onLongPress(action);
        }, LONG_PRESS_MS);
      } : undefined}
      onPointerUp={onLongPress ? clearTimer : undefined}
      onPointerLeave={onLongPress ? clearTimer : undefined}
      onPointerCancel={onLongPress ? clearTimer : undefined}
      onContextMenu={onLongPress ? (e) => e.preventDefault() : undefined}
      onClick={() => {
        if (onLongPress && longPressedRef.current) { longPressedRef.current = false; return; }
        run();
      }}
    >
      {glyph || (Icon ? <Icon size={16} /> : t(action.i18nKey))}
      {showLabel && <span className="sb-label">{t(action.i18nKey)}</span>}
    </button>
  );
}

/** The mark chips shared by the selection bubble and the context dock. */
export function MarkChips({ editor, ctx, onAction, onLongPress, onRestore, pins }) {
  const { t } = useI18n();
  if (!editor) return null;
  const marks = [...FORMAT_ACTIONS, ...(CODE_ACTION ? [CODE_ACTION] : [])];
  const glyphs = {
    bold: <strong>B</strong>,
    italic: <em>I</em>,
    underline: <u>U</u>,
    code: '</>',
    spoiler: t('bubble.spoiler'),
  };
  return (
    <>
      {marks.map((action) => (
        <ActionChip key={action.id} action={action} editor={editor} ctx={ctx} glyph={glyphs[action.id]} onAction={onAction} onRestore={onRestore} onLongPress={onLongPress} pinned={!!(pins && pins.includes(action.id))} />
      ))}
      <span className="table-bubble-sep" />
      <button
        type="button"
        className={`sb-btn wide${editor.isActive('link') ? ' active' : ''}`}
        title={t('toolbar.link')}
        aria-label={t('toolbar.link')}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (onRestore) onRestore();
          Promise.resolve(insertLink(editor, ctx)).catch(() => ctx.notify('toast.networkError', 'error'));
          if (onAction) onAction({ id: 'link' });
        }}
      >
        {t('bubble.link')}
      </button>
      {CLEAR_ACTION && <ActionChip action={CLEAR_ACTION} editor={editor} ctx={ctx} onAction={onAction} onRestore={onRestore} onLongPress={onLongPress} pinned={!!(pins && pins.includes(CLEAR_ACTION.id))} />}
    </>
  );
}

export default function SelectionBubble({ editor, ctx, suppress = false }) {
  const { t } = useI18n();
  const [moreOpen, setMoreOpen] = useState(false);
  if (!editor) return null;

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="selectionBubble"
      shouldShow={({ editor: ed, from, to }) => {
        if (suppress) return false;
        if (from === to) return false;
        if (isInTableCell(ed)) return false;
        return true;
      }}
      tippyOptions={{ placement: 'top', duration: 120 }}
    >
      <div className="selection-bubble">
        <div className="sb-row">
          <MarkChips editor={editor} ctx={ctx} />
          <button
            type="button"
            className={`sb-btn wide${moreOpen ? ' active' : ''}`}
            title={t('bubble.more')}
            aria-label={t('bubble.more')}
            aria-expanded={moreOpen}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setMoreOpen((v) => !v)}
          >
            {t('bubble.more')}
          </button>
        </div>
        {moreOpen && (
          <div className="sb-row sb-more-row">
            {blockActions()
              .filter((action) => isActionEnabled(action, editor))
              .map((action) => <ActionChip key={action.id} action={action} editor={editor} ctx={ctx} />)}
          </div>
        )}
      </div>
    </BubbleMenu>
  );
}
