/**
 * Wave 5 Task 3.2 — TABLE_MATH_ACTIONS lifted into the registry.
 * Σ appends a total row; low coverage notifies instead of alerting.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';

import { TABLE_MATH_ACTIONS, isActionEnabled } from '../web/src/editor/editor-actions.js';

if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => ({
    length: 0,
    item: () => null,
    [Symbol.iterator]: function* () {},
  });
  Range.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0,
  });
}

const editors = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

/** Editor with a 3-row table: header + two numeric rows in column 2. */
function tableEditor() {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [StarterKit, Table, TableRow, TableHeader, TableCell],
    content: '',
  });
  editors.push(editor);
  editor.commands.setContent(
    '<table><tbody>'
    + '<tr><th><p>Item</p></th><th><p>Amount</p></th></tr>'
    + '<tr><td><p>a</p></td><td><p>10</p></td></tr>'
    + '<tr><td><p>b</p></td><td><p>32</p></td></tr>'
    + '</tbody></table>',
  );
  let cell = null;
  editor.state.doc.descendants((node, pos) => {
    if (cell === null && node.type.name === 'tableCell') cell = pos;
  });
  editor.commands.setTextSelection(cell + 2);
  return editor;
}

function rowsText(editor) {
  const rows = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name !== 'tableRow') return true;
    const cells = [];
    node.forEach((c) => cells.push(c.textContent || ''));
    rows.push(cells);
    return false;
  });
  return rows;
}

describe('wave5 TABLE_MATH_ACTIONS', () => {
  it('all math actions allow table cells', () => {
    const editor = tableEditor();
    for (const action of TABLE_MATH_ACTIONS) {
      expect(action.allowInTableCell).toBe(true);
      expect(isActionEnabled(action, editor)).toBe(true);
    }
  });

  it('sumColumn appends a total row for a numeric column', () => {
    const editor = tableEditor();
    let amountCell = null;
    let seen = 0;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') {
        seen += 1;
        if (seen === 4) amountCell = pos;
      }
      return amountCell === null;
    });
    editor.commands.setTextSelection(amountCell + 2);

    const sum = TABLE_MATH_ACTIONS.find((a) => a.id === 'sumColumn');
    const notes = [];
    sum.run(editor, { notify: (k, ty) => notes.push([k, ty]) });

    const rows = rowsText(editor);
    expect(rows.length).toBe(4);
    expect(rows[3][0]).toBe('Σ');
    expect(rows[3][1]).toBe('42');
    expect(notes).toEqual([]);
  });

  it('sumColumn refuses low-coverage columns via notify', () => {
    const editor = tableEditor();
    const sum = TABLE_MATH_ACTIONS.find((a) => a.id === 'sumColumn');
    const notes = [];
    sum.run(editor, { notify: (k, ty) => notes.push([k, ty]) });
    expect(rowsText(editor).length).toBe(3);
    expect(notes).toEqual([['table.lowCoverage', 'error']]);
  });

  it('sortAsc keeps body order for already-sorted numeric column', () => {
    const editor = tableEditor();
    const sort = TABLE_MATH_ACTIONS.find((a) => a.id === 'sortAsc');
    sort.run(editor, { notify: () => {} });
    const rows = rowsText(editor);
    expect(rows[1][0]).toBe('a');
    expect(rows[2][0]).toBe('b');
  });
});
