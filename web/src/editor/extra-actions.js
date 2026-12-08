/**
 * Palette extras: smart cleanup, selection conversions, block operations.
 * Registered into editor-actions EXTRA_ACTIONS.
 */
import { cleanText, normalizeFa } from './cleanup.js';

function esc(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Clean the selection, or the whole document text when nothing is selected.
 * Selection path is one replace (one undo). Whole-doc path rebuilds plain
 * paragraphs — formatting is intentionally not preserved there; the toast
 * tells the user, and undo restores everything in one step.
 */
export function cleanupSelection(editor, ctx) {
  if (!editor) return;
  const { from, to, empty } = editor.state.selection;
  if (!empty) {
    const text = editor.state.doc.textBetween(from, to, '\n');
    const cleaned = normalizeFa(cleanText(text));
    if (cleaned === text) { ctx.notify('toast.nothingToClean', 'info'); return; }
    editor.chain().focus().deleteRange({ from, to }).insertContent(esc(cleaned)).run();
    ctx.notify('toast.cleaned', 'success');
    return;
  }
  const full = editor.getText();
  const cleaned = normalizeFa(cleanText(full));
  if (cleaned === full) { ctx.notify('toast.nothingToClean', 'info'); return; }
  const html = cleaned.split('\n\n').map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  editor.commands.setContent(html || '<p></p>', true);
  ctx.notify('toast.cleaned', 'success');
}

/** Reorder top-level blocks by swapping the caret's block with a sibling. */
export function moveBlock(editor, dir) {
  if (!editor) return false;
  const $pos = editor.state.doc.resolve(editor.state.selection.from);
  if ($pos.depth < 1) return false;
  const index = $pos.index($pos.depth - 1);
  const children = [];
  editor.state.doc.forEach((child) => children.push(child));
  const swapWith = index + dir;
  if (swapWith < 0 || swapWith >= children.length) return false;
  const reordered = [...children];
  const [moved] = reordered.splice(index, 1);
  reordered.splice(swapWith, 0, moved);
  editor.commands.setContent(reordered.map((n) => n.toJSON()), true);
  return true;
}

/** Duplicate the block the caret is in. */
export function duplicateBlock(editor) {
  if (!editor) return false;
  const $pos = editor.state.doc.resolve(editor.state.selection.from);
  if ($pos.depth < 1) return false;
  const node = $pos.node($pos.depth);
  const pos = $pos.before($pos.depth);
  editor.chain().focus().insertContentAt(pos + node.nodeSize, node.toJSON()).run();
  return true;
}

/** Delete the block the caret is in. */
export function deleteBlock(editor) {
  if (!editor) return false;
  const $pos = editor.state.doc.resolve(editor.state.selection.from);
  if ($pos.depth < 1) return false;
  const node = $pos.node($pos.depth);
  const pos = $pos.before($pos.depth);
  editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run();
  return true;
}

/** Convert selected lines (one per line) into a list/checklist block. */
export function convertSelectionToList(editor, kind) {
  if (!editor) return false;
  const { from, to } = editor.state.selection;
  const text = editor.state.doc.textBetween(from, to, '\n');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return false;
  const items = lines.map((l) => `<li>${esc(l)}</li>`).join('');
  const html = kind === 'taskList'
    ? `<ul data-type="taskList">${items}</ul>`
    : kind === 'orderedList'
      ? `<ol>${items}</ol>`
      : `<ul>${items}</ul>`;
  editor.chain().focus().deleteRange({ from, to }).insertContent(html).run();
  return true;
}
