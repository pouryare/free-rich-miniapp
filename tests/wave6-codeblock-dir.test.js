/**
 * Wave 6 — code-block exit (Enter + tap-out paragraph) + auto direction.
 *
 * Enter on an empty last line of a code block exits the block; a trailing
 * code block also gets an empty paragraph below it so tapping outside the
 * block on mobile lands in that paragraph. Enter elsewhere stays a newline.
 * Every text block (except code) carries dir="auto" as a decoration.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';

import { CodeBlockExit, AutoDir } from '../web/src/components/extensions.js';

const editors = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

function makeEditor(content) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [StarterKit, CodeBlockExit, AutoDir],
    content,
  });
  editors.push(editor);
  return editor;
}

function enter(editor) {
  editor.view.dom.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
  );
}

describe('code block Enter exit', () => {
  it('Enter at end of a code block ending with a blank line exits', () => {
    const editor = makeEditor('<pre><code>line1\n</code></pre><p>after</p>');
    editor.commands.focus('end');
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    // caret at end of the code block's trailing blank line
    let codePos = null;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'codeBlock') codePos = pos + node.nodeSize - 1;
    });
    editor.commands.setTextSelection(codePos);
    enter(editor);
    expect(editor.isActive('codeBlock')).toBe(false);
    expect(editor.getText()).not.toContain('undefined');
  });

  it('trailing code block gets an empty paragraph below it to tap into', () => {
    const editor = makeEditor('<pre><code>x\n</code></pre>');
    const types = [];
    editor.state.doc.forEach((n) => types.push(n.type.name));
    expect(types).toEqual(['codeBlock', 'paragraph']);
    expect(editor.state.doc.lastChild.textContent).toBe('');
  });

  it('Enter mid-code adds a newline, stays in the block', () => {
    const editor = makeEditor('<pre><code>ab</code></pre>');
    editor.commands.setTextSelection(2); // between a and b
    enter(editor);
    expect(editor.isActive('codeBlock')).toBe(true);
    // code text + block separator + tap-out paragraph
    expect(editor.getText()).toBe('a\nb\n\n');
    expect(editor.getText()).toContain('a\nb');
  });

  it('Enter on a non-blank last line adds a newline', () => {
    const editor = makeEditor('<pre><code>ab</code></pre>');
    // caret at the end of the code text (inside the block, not the
    // auto-inserted paragraph below it)
    let codeEnd = null;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'codeBlock') codeEnd = pos + node.nodeSize - 1;
    });
    editor.commands.setTextSelection(codeEnd);
    enter(editor);
    expect(editor.isActive('codeBlock')).toBe(true);
    expect(editor.getText()).toContain('ab\n');
  });

  it('tapping the paragraph below the code block exits the block', () => {
    const editor = makeEditor('<pre><code>x</code></pre>');
    expect(editor.state.doc.lastChild.type.name).toBe('paragraph');
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    expect(editor.isActive('codeBlock')).toBe(false);
  });
});

describe('auto direction decorations', () => {
  it('text blocks get dir=auto, code block does not', () => {
    const editor = makeEditor('<p>hello</p><pre><code>x</code></pre><h1>Title</h1>');
    const dirs = [];
    editor.view.dom.querySelectorAll('[dir="auto"]').forEach((el) => dirs.push(el.tagName));
    expect(dirs).toContain('P');
    expect(dirs).toContain('H1');
    expect(editor.view.dom.querySelector('pre')?.getAttribute('dir')).not.toBe('auto');
  });
});
