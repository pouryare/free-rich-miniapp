/**
 * Wave 10 — friend-reported regressions:
 *  1. Dock drag sometimes snaps back to the old side (pointer-up read the
 *     circle rect after the drag state was cleared and the button had
 *     re-rendered at its old snapped edge). Snap must come from the
 *     pointer-up point, which no re-render can move.
 *  2. Trapping inside blockquote/codeBlock on the last line: a trailing
 *     quote or code block must offer a tap-out paragraph, and Enter on an
 *     empty last line must exit both.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';

import { snapFromPoint } from '../web/src/components/ContextDock.jsx';
import { CodeBlockExit, AutoDir } from '../web/src/components/extensions.js';

describe('snapFromPoint (pointer-up snap)', () => {
  const paneRect = { left: 0, top: 0, width: 360, height: 640 };
  const circle = { size: 48 };

  it('pointer in left half snaps to start, Y from the pointer', () => {
    // pointer (40, 224); circle offset by half size → top 200
    expect(snapFromPoint({ x: 40, y: 224 }, paneRect, circle)).toEqual({ side: 'start', top: 200 });
  });

  it('pointer in right half snaps to end', () => {
    expect(snapFromPoint({ x: 320, y: 224 }, paneRect, circle).side).toBe('end');
  });

  it('respects pane offset', () => {
    const p = { left: 100, top: 50, width: 360, height: 640 };
    // pointer rel x = 140 → center-ish left half → start; rel y = 250, top 226
    expect(snapFromPoint({ x: 240, y: 300 }, p, circle)).toEqual({ side: 'start', top: 226 });
  });

  it('top clamps at 0 near the pane top', () => {
    expect(snapFromPoint({ x: 40, y: 10 }, paneRect, circle).top).toBe(0);
  });
});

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

function topTypes(editor) {
  const types = [];
  editor.state.doc.forEach((n) => types.push(n.type.name));
  return types;
}

describe('trailing blockquote exit', () => {
  it('trailing blockquote gets a tap-out paragraph below it', () => {
    const editor = makeEditor('<blockquote><p>quoted</p></blockquote>');
    expect(topTypes(editor)).toEqual(['blockquote', 'paragraph']);
  });

  it('Enter on an empty paragraph inside a trailing blockquote exits', () => {
    const editor = makeEditor('<blockquote><p>quoted</p><p></p></blockquote>');
    // caret in the empty paragraph INSIDE the quote (parent is blockquote),
    // not the tap-out paragraph the plugin adds after it
    let emptyPos = null;
    editor.state.doc.descendants((node, pos, parent) => {
      if (node.type.name === 'paragraph' && node.textContent === '' && parent?.type.name === 'blockquote') emptyPos = pos + 1;
    });
    expect(emptyPos).not.toBeNull();
    editor.commands.setTextSelection(emptyPos);
    expect(editor.isActive('blockquote')).toBe(true);
    enter(editor);
    expect(editor.isActive('blockquote')).toBe(false);
  });

  it('Enter on a non-empty quoted line stays in the quote', () => {
    const editor = makeEditor('<blockquote><p>quoted</p></blockquote>');
    editor.commands.setTextSelection(2); // inside "quoted"
    enter(editor);
    expect(editor.isActive('blockquote')).toBe(true);
  });
});

describe('code block Enter exit (regression guard)', () => {
  it('Enter on an empty last code line exits', () => {
    const editor = makeEditor('<pre><code>line1\n</code></pre>');
    let codePos = null;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'codeBlock') codePos = pos + node.nodeSize - 1;
    });
    editor.commands.setTextSelection(codePos);
    enter(editor);
    expect(editor.isActive('codeBlock')).toBe(false);
  });
});
