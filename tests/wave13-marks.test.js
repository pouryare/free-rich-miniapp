/**
 * Wave 13 — "cannot spoil any text", "bold/italic must apply only to selected
 * words", "insert button does not work but table 3x3 works".
 *
 * Exercises the exact FORMAT_ACTIONS registry runs against a real editor
 * with a text selection, the way the dock/bubble chips invoke them.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';

import { Spoiler } from '../web/src/components/extensions.js';
import { FORMAT_ACTIONS } from '../web/src/editor/editor-actions.js';

const editors = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

function makeEditor(content) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [StarterKit, Underline, Spoiler],
    content,
  });
  editors.push(editor);
  return editor;
}

const byId = (id) => FORMAT_ACTIONS.find((a) => a.id === id);

function selectWord(editor) {
  // '<p>hello world again</p>' — select "world" (positions 7..12)
  editor.commands.setTextSelection({ from: 7, to: 12 });
}

describe('format marks apply to the selection only', () => {
  it('bold wraps only the selected word', () => {
    const editor = makeEditor('<p>hello world again</p>');
    selectWord(editor);
    byId('bold').run(editor);
    expect(editor.getHTML()).toContain('<strong>world</strong>');
    expect(editor.getHTML()).toContain('hello ');
    expect(editor.getHTML()).toContain(' again');
    expect(editor.getHTML()).not.toContain('<strong>hello');
  });

  it('italic wraps only the selected word', () => {
    const editor = makeEditor('<p>hello world again</p>');
    selectWord(editor);
    byId('italic').run(editor);
    expect(editor.getHTML()).toContain('<em>world</em>');
  });

  it('spoiler wraps only the selected word with tg-spoiler', () => {
    const editor = makeEditor('<p>hello world again</p>');
    selectWord(editor);
    byId('spoiler').run(editor);
    expect(editor.getHTML()).toContain('tg-spoiler');
    expect(editor.getHTML()).toContain('world');
    expect(editor.getHTML()).not.toContain('data-spoiler>hello');
  });

  it('spoiler toggles off on second run over the same selection', () => {
    const editor = makeEditor('<p>hello world again</p>');
    selectWord(editor);
    byId('spoiler').run(editor);
    selectWord(editor);
    byId('spoiler').run(editor);
    expect(editor.getHTML()).not.toContain('tg-spoiler');
  });
});

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

const typingKeyTest = new PluginKey('typingShortcutsTest');

/** Mirrors the typingShortcuts inline extension's slash branch (useTfrEditor.js). */
function makeSlashExtension(slashRef) {
  return Extension.create({
    name: 'typingShortcutsTest',
    addProseMirrorPlugins() {
      const ed = this.editor;
      return [
        new Plugin({
          key: typingKeyTest,
          props: {
            handleTextInput(view, from, _to, text) {
              if (text === '/' && slashRef.current) {
                const $pos = view.state.doc.resolve(from);
                if ($pos.parentOffset === 0) {
                  slashRef.current(ed);
                  return true;
                }
              }
              return false;
            },
          },
        }),
      ];
    },
  });
}

describe('slash at line start opens palette (consumed)', () => {
  it('calls onSlash and consumes the slash in an empty paragraph', () => {
    const calls = [];
    const slashRef = { current: (ed) => calls.push(ed) };
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: [StarterKit, makeSlashExtension(slashRef)],
      content: '<p></p>',
    });
    editors.push(editor);
    const view = editor.view;
    const plugin = view.state.plugins.find((p) => String(p.key).startsWith('typingShortcutsTest'));
    expect(plugin).toBeTruthy();
    const consumed = plugin.props.handleTextInput(view, 1, 1, '/');
    expect(consumed).toBe(true);
    expect(calls.length).toBe(1);
  });

  it('ignores slash mid-line', () => {
    const calls = [];
    const slashRef = { current: (ed) => calls.push(ed) };
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: [StarterKit, makeSlashExtension(slashRef)],
      content: '<p>ab</p>',
    });
    editors.push(editor);
    const view = editor.view;
    const plugin = view.state.plugins.find((p) => String(p.key).startsWith('typingShortcutsTest'));
    const consumed = plugin.props.handleTextInput(view, 3, 3, '/');
    expect(consumed).toBe(false);
    expect(calls.length).toBe(0);
  });
});
