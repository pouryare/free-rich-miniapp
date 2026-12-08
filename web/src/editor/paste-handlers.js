/**
 * Clipboard/drag glue for the editor.
 *
 * One ProseMirror handlePaste/handleDrop chain:
 *   1. media files (paste or drop) -> insert as upload blocks
 *   2. tabular clipboard inside a table -> table paste handler (existing)
 *   3. Markdown-ish plain text -> smart paste conversion
 *   4. everything else -> default ProseMirror paste (returns false)
 *
 * Typing shortcuts are handled by a plugin in useTfrEditor using the pure
 * matchers in typing-shortcuts.js.
 */
import { parseSmartPaste } from './smart-paste.js';
import { insertLocalFile } from './editor-actions.js';
import { createTablePasteHandler } from './table-paste.js';

const MEDIA_ACCEPT = ['photo', 'video', 'audio'];

function filesFrom(data) {
  if (!data) return [];
  const fromItems = [];
  if (data.items) {
    for (const item of data.items) {
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) fromItems.push(file);
      }
    }
  }
  if (fromItems.length) return fromItems;
  return data.files ? Array.from(data.files) : [];
}

/**
 * @param {{ editor: object, ctx: object, onPasteRejected?: Function }} deps
 * editor is needed because handlePaste runs before the editor instance exists.
 */
export function createPasteHandlers({ getEditor, ctx, onPasteRejected }) {
  const tableHandler = createTablePasteHandler({ onReject: onPasteRejected });

  const insertFiles = (files) => {
    const editor = getEditor && getEditor();
    if (!editor) return false;
    let handled = false;
    for (const file of files) {
      if (insertLocalFile(editor, ctx, file, MEDIA_ACCEPT)) handled = true;
    }
    return handled;
  };

  const handlePaste = (view, event) => {
    const data = event.clipboardData;
    if (!data) return false;

    const files = filesFrom(data);
    if (files.length && insertFiles(files)) {
      event.preventDefault();
      return true;
    }

    if (tableHandler(view, event)) return true;

    const text = data.getData('text/plain');
    const html = data.getData('text/html');
    // Only convert plain text; rich HTML pastes keep ProseMirror's handling.
    if (text && !html) {
      const converted = parseSmartPaste(text);
      if (converted && converted !== text) {
        const editor = getEditor && getEditor();
        if (editor) {
          editor.chain().focus().insertContent(converted).run();
          event.preventDefault();
          return true;
        }
      }
    }
    return false;
  };

  const handleDrop = (view, event) => {
    const files = filesFrom(event.dataTransfer);
    if (files.length && insertFiles(files)) {
      event.preventDefault();
      return true;
    }
    return false;
  };

  return { handlePaste, handleDrop };
}
