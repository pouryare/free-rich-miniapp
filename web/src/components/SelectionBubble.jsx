/**
 * SelectionBubble — floating formatting toolbar for text selections.
 * Mirrors the table bubble pattern: appears beside the selection so the most
 * common thumb journeys (bold/link/spoiler) need no menu trip. Suppressed
 * inside table cells, where only plain text survives.
 */
import { BubbleMenu } from '@tiptap/react';
import { insertLink, isInTableCell } from '../editor/editor-actions.js';
import { useI18n } from '../i18n/index.js';

export default function SelectionBubble({ editor, ctx }) {
  const { t } = useI18n();
  if (!editor) return null;

  const run = (fn) => () => {
    Promise.resolve(fn(editor, ctx)).catch(() => ctx.notify('toast.networkError', 'error'));
  };
  const chain = (fn) => () => fn(editor.chain().focus()).run();

  const italicActive = editor.isActive('italic');
  const boldActive = editor.isActive('bold');

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="selectionBubble"
      shouldShow={({ editor: ed, from, to }) => {
        if (from === to) return false;
        if (isInTableCell(ed)) return false;
        return true;
      }}
      tippyOptions={{ placement: 'top', duration: 120 }}
    >
      <div className="selection-bubble">
        <button
          type="button"
          className={`sb-btn${boldActive ? ' active' : ''}`}
          title={t('format.bold')}
          aria-label={t('format.bold')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={chain((c) => c.toggleBold())}
        >
          <strong>B</strong>
        </button>
        <button
          type="button"
          className={`sb-btn${italicActive ? ' active' : ''}`}
          title={t('format.italic')}
          aria-label={t('format.italic')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={chain((c) => c.toggleItalic())}
        >
          <em>I</em>
        </button>
        <button
          type="button"
          className="sb-btn"
          title={t('format.underline')}
          aria-label={t('format.underline')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={chain((c) => c.toggleUnderline())}
        >
          <u>U</u>
        </button>
        <button
          type="button"
          className="sb-btn"
          title={t('format.code')}
          aria-label={t('format.code')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={chain((c) => c.toggleCode())}
        >
          {'</>'}
        </button>
        <button
          type="button"
          className="sb-btn"
          title={t('format.spoiler')}
          aria-label={t('format.spoiler')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={chain((c) => c.toggleSpoiler())}
        >
          {t('bubble.spoiler')}
        </button>
        <span className="table-bubble-sep" />
        <button
          type="button"
          className="sb-btn wide"
          title={t('toolbar.link')}
          aria-label={t('toolbar.link')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={run((ed, c) => insertLink(ed, c))}
        >
          {t('bubble.link')}
        </button>
      </div>
    </BubbleMenu>
  );
}
