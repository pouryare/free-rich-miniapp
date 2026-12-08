/**
 * Wave 5 Task 3.1 — detectContext(editor).
 *
 * Precedence: empty > table > media > link > selection > block.
 * Table wins over selection (a selection inside a cell is still a table
 * context); media/link are node/mark contexts that beat a bare selection.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';

import { detectContext } from '../web/src/editor/context.js';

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

function makeEditor(content) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [StarterKit, Link.configure({ openOnClick: false }), Image, Table, TableRow, TableHeader, TableCell],
    content,
  });
  editors.push(editor);
  return editor;
}

describe('wave5 detectContext', () => {
  it('null editor is empty', () => {
    expect(detectContext(null)).toBe('empty');
  });

  it('blank document is empty', () => {
    const editor = makeEditor('');
    expect(editor.getText()).toBe('');
    expect(detectContext(editor)).toBe('empty');
  });

  it('caret in a paragraph is block', () => {
    const editor = makeEditor('<p>hello</p>');
    editor.commands.setTextSelection(3);
    expect(detectContext(editor)).toBe('block');
  });

  it('non-empty selection outside special nodes is selection', () => {
    const editor = makeEditor('<p>hello wave</p>');
    editor.commands.setTextSelection({ from: 1, to: 6 });
    expect(detectContext(editor)).toBe('selection');
  });

  it('caret in a table cell is table (beats selection)', () => {
    const editor = makeEditor('<p>before</p>');
    editor.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: true });
    let firstCell = null;
    editor.state.doc.descendants((node, pos) => {
      if (firstCell === null && node.type.name === 'tableCell') firstCell = pos;
    });
    editor.commands.setTextSelection(firstCell + 2);
    expect(detectContext(editor)).toBe('table');
    editor.commands.setTextSelection({ from: firstCell + 1, to: firstCell + 2 });
    expect(detectContext(editor)).toBe('table');
  });

  it('caret on an image node is media', () => {
    const editor = makeEditor('');
    editor.commands.setImage({ src: 'https://example.com/a.jpg' });
    // Node selection on the image (clicking media selects the node).
    let imgPos = null;
    editor.state.doc.descendants((node, pos) => {
      if (imgPos === null && node.type.name === 'image') imgPos = pos;
    });
    editor.commands.setNodeSelection(imgPos);
    expect(detectContext(editor)).toBe('media');
  });

  it('caret inside link text is link', () => {
    const editor = makeEditor('<p><a href="https://example.com">go</a> now</p>');
    // pos 1 = paragraph start, pos 2 = inside link text
    editor.commands.setTextSelection(2);
    expect(detectContext(editor)).toBe('link');
  });

  it('selection spanning plain text is selection, not link', () => {
    const editor = makeEditor('<p>plain <a href="https://example.com">link</a></p>');
    editor.commands.setTextSelection({ from: 1, to: 6 });
    expect(detectContext(editor)).toBe('selection');
  });
});
