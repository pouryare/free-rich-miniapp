/**
 * Context detection for the wave 5 context dock.
 *
 * Maps the live editor state to one dock state. Precedence (first match wins):
 *   empty    — document has no text at all
 *   table    — caret/selection inside a table cell (beats selection: a
 *              selection inside a cell is still a table context)
 *   media    — caret/node-selection on image/mediaBlock/galleryBlock/mapBlock
 *   link     — caret (or selection start) inside a link mark
 *   selection— non-empty selection outside the node contexts above
 *   block    — caret in a normal block
 *
 * Pure and defensive: any editor shape problem falls back to 'block'
 * (or 'empty' for a null editor), never throws.
 */
import { isInTableCell } from './editor-actions.js';

const MEDIA_NODES = ['image', 'mediaBlock', 'galleryBlock', 'mapBlock'];

/**
 * @param {object|null} editor
 * @returns {'empty'|'table'|'media'|'link'|'selection'|'block'}
 */
export function detectContext(editor) {
  if (!editor) return 'empty';
  try {
    const doc = editor.state && editor.state.doc;
    if (!doc) return 'empty';
    if (!doc.textContent || doc.textContent.trim() === '') {
      // A document holding only a media node has no text but is not "empty"
      // for dock purposes — media detection below still applies. Only a
      // truly content-less doc reports empty.
      let hasContent = false;
      doc.descendants((node) => {
        if (node.isAtom || node.type.name === 'table') hasContent = true;
        return !hasContent;
      });
      if (!hasContent) return 'empty';
    }

    if (isInTableCell(editor)) return 'table';

    for (const name of MEDIA_NODES) {
      if (editor.isActive(name)) return 'media';
    }

    const { from, to } = editor.state.selection;
    if (editor.isActive('link')) {
      // Caret inside link text, or a selection that starts inside a link.
      // A wide selection starting in plain text stays 'selection'.
      if (from === to) return 'link';
      const anchorHasLink = (() => {
        try {
          const marks = doc.resolve(from).marks();
          return marks.some((m) => m.type.name === 'link');
        } catch {
          return false;
        }
      })();
      if (anchorHasLink) return 'link';
    }

    if (from !== to) return 'selection';
    return 'block';
  } catch {
    return 'block';
  }
}
