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
import { useState } from 'react';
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

export default function SelectionBubble({ editor, ctx, suppress = false }) {
  const { t } = useI18n();
  const [moreOpen, setMoreOpen] = useState(false);
  if (!editor) return null;

  const run = (action) => () => {
    Promise.resolve(action.run(editor, ctx)).catch(() => ctx.notify('toast.networkError', 'error'));
  };

  const chip = (action, glyph) => {
    const Icon = action.icon;
    return (
      <button
        key={action.id}
        type="button"
        className={`sb-btn${isActionActive(action, editor, ctx) ? ' active' : ''}`}
        title={t(action.i18nKey)}
        aria-label={t(action.i18nKey)}
        aria-pressed={isActionActive(action, editor, ctx)}
        onMouseDown={(e) => e.preventDefault()}
        onClick={run(action)}
      >
        {glyph || (Icon ? <Icon size={16} /> : t(action.i18nKey))}
      </button>
    );
  };

  const linkActive = editor.isActive('link');
  const marks = [...FORMAT_ACTIONS, ...(CODE_ACTION ? [CODE_ACTION] : [])];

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
          {marks.map((action) => chip(action, {
            bold: <strong>B</strong>,
            italic: <em>I</em>,
            underline: <u>U</u>,
            code: '</>',
            spoiler: t('bubble.spoiler'),
          }[action.id]))}
          <span className="table-bubble-sep" />
          <button
            type="button"
            className={`sb-btn wide${linkActive ? ' active' : ''}`}
            title={t('toolbar.link')}
            aria-label={t('toolbar.link')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              Promise.resolve(insertLink(editor, ctx)).catch(() => ctx.notify('toast.networkError', 'error'));
            }}
          >
            {t('bubble.link')}
          </button>
          {CLEAR_ACTION && chip(CLEAR_ACTION)}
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
              .map((action) => chip(action))}
          </div>
        )}
      </div>
    </BubbleMenu>
  );
}
