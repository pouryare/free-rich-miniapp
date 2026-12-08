/**
 * Wave 5 Task 1.1 — table-cell action allowance.
 *
 * Inside a table cell only plain text survives Telegram serialization, so
 * formatting/insert actions stay disabled there — but the table's own
 * row/column actions must remain enabled (they are the whole point of being
 * in the cell). Actions opt in via `allowInTableCell: true`.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';

import {
  TABLE_ACTIONS,
  FORMAT_ACTIONS,
  TEXT_STYLE_ACTIONS,
  isActionEnabled,
  isInTableCell,
} from '../web/src/editor/editor-actions.js';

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

/** Editor with a 2x2 table (header row) and a plain paragraph after it. */
function makeEditor() {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [StarterKit, Table, TableRow, TableHeader, TableCell],
    content: '<p>outside</p>',
  });
  editors.push(editor);
  editor.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: true });
  return editor;
}

function caretInFirstCell(editor) {
  let firstCell = null;
  editor.state.doc.descendants((node, pos) => {
    if (firstCell === null && node.type.name === 'tableCell') firstCell = pos;
  });
  editor.commands.setTextSelection(firstCell + 2);
}

function caretOutsideTable(editor) {
  let lastPos = null;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'paragraph' && pos > 0) lastPos = pos;
  });
  editor.commands.setTextSelection(lastPos + 1);
}

describe('wave5 table-cell allowance', () => {
  it('caret in a cell: table actions enabled, formatting disabled', () => {
    const editor = makeEditor();
    caretInFirstCell(editor);
    expect(isInTableCell(editor)).toBe(true);

    const addRow = TABLE_ACTIONS.find((a) => a.id === 'addRow');
    expect(addRow.allowInTableCell).toBe(true);
    expect(isActionEnabled(addRow, editor)).toBe(true);

    for (const action of TABLE_ACTIONS) {
      expect(isActionEnabled(action, editor)).toBe(true);
    }

    const bold = FORMAT_ACTIONS.find((a) => a.id === 'bold');
    expect(isActionEnabled(bold, editor)).toBe(false);

    const paragraph = TEXT_STYLE_ACTIONS.find((a) => a.id === 'paragraph');
    expect(isActionEnabled(paragraph, editor)).toBe(false);
  });

  it('caret outside a table: formatting and table-free actions enabled', () => {
    const editor = makeEditor();
    caretOutsideTable(editor);
    expect(isInTableCell(editor)).toBe(false);

    const bold = FORMAT_ACTIONS.find((a) => a.id === 'bold');
    expect(isActionEnabled(bold, editor)).toBe(true);
  });

  it('enabled() predicate still respected for allowInTableCell actions', () => {
    const editor = makeEditor();
    caretInFirstCell(editor);
    const gated = { id: 'gated', allowInTableCell: true, enabled: () => false };
    expect(isActionEnabled(gated, editor)).toBe(false);
    const open = { id: 'open', allowInTableCell: true };
    expect(isActionEnabled(open, editor)).toBe(true);
  });

  it('null editor disables everything', () => {
    const bold = FORMAT_ACTIONS.find((a) => a.id === 'bold');
    expect(isActionEnabled(bold, null)).toBe(false);
  });
});
