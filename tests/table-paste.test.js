/**
 * Table paste — writes a clipboard matrix into a real TipTap table.
 *
 * jsdom has no layout, so ProseMirror's DOM measurement is stubbed the same way
 * the desktop app's suite does it.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';

import { pasteMatrixIntoTable } from '../web/src/editor/table-paste.js';

if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => ({
    length: 0,
    item: () => null,
    [Symbol.iterator]: function* () {},
  });
  Range.prototype.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  });
}

const editors = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

/** An editor holding a rows×cols table, caret in the first cell. */
function tableEditor(rows, cols, withHeaderRow = false) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [StarterKit, Table, TableRow, TableHeader, TableCell],
    content: '<p></p>',
  });
  editors.push(editor);
  editor.commands.insertTable({ rows, cols, withHeaderRow });
  let firstCell = null;
  editor.state.doc.descendants((node, pos) => {
    if (firstCell === null && node.type.name === 'tableCell') firstCell = pos;
  });
  editor.commands.setTextSelection(firstCell + 2);
  return editor;
}

/** The table as an array of arrays of cell text. */
function tableText(editor) {
  const out = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'tableRow') {
      const row = [];
      node.forEach((cell) => row.push(cell.textContent));
      out.push(row);
    }
  });
  return out;
}

/** The table as an array of arrays of cell type names. */
function tableTypes(editor) {
  const out = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'tableRow') {
      const row = [];
      node.forEach((cell) => row.push(cell.type.name));
      out.push(row);
    }
  });
  return out;
}

describe('pasteMatrixIntoTable', () => {
  it('grows the table and writes each value into its own cell', () => {
    const editor = tableEditor(1, 1);
    expect(pasteMatrixIntoTable(editor.view, [['a', 'b'], ['c', 'd']])).toBe(true);
    expect(tableText(editor)).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('never shrinks a table the paste is smaller than', () => {
    const editor = tableEditor(2, 2);
    pasteMatrixIntoTable(editor.view, [['x']]);
    expect(tableText(editor)).toEqual([
      ['x', ''],
      ['', ''],
    ]);
  });

  it('keeps a header row as th when the paste adds columns', () => {
    const editor = tableEditor(1, 2, true);
    pasteMatrixIntoTable(editor.view, [['a', 'b', 'c']]);
    // The appended cell must be a th like its row, not a td.
    expect(tableTypes(editor)).toEqual([['tableHeader', 'tableHeader', 'tableHeader']]);
    expect(tableText(editor)).toEqual([['a', 'b', 'c']]);
  });

  it('appends td cells to a body row', () => {
    const editor = tableEditor(1, 1, false);
    pasteMatrixIntoTable(editor.view, [['a', 'b']]);
    expect(tableTypes(editor)).toEqual([['tableCell', 'tableCell']]);
  });

  it('refuses a paste wider than Telegram allows, without changing the table', () => {
    const editor = tableEditor(1, 1);
    const wide = [Array.from({ length: 21 }, (_, i) => `c${i}`)];
    const before = tableText(editor);
    expect(pasteMatrixIntoTable(editor.view, wide)).toBe(true);
    expect(tableText(editor)).toEqual(before);
  });
});