/**
 * useTfrEditor — builds the TipTap editor instance with every extension the
 * Telegram Bot API 10.1 rich message format needs.
 *
 * The editor lives in App.jsx and is passed down as a prop, so no module-level
 * or `window` globals are involved.
 *
 * @module components/useTfrEditor
 */

import { useRef } from 'react';
import { Extension, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Placeholder from '@tiptap/extension-placeholder';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import Highlight from '@tiptap/extension-highlight';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';

import {
  AutoDir,
  CodeBlockExit,
  Details,
  Footer,
  GalleryBlock,
  InlineMath,
  MapBlock,
  MathBlock,
  MediaCaption,
  MediaBlock,
  PullQuote,
  QuoteAttribution,
  Spoiler,
} from './extensions.js';
import { EDITOR_MEDIA_SCHEMES, safeUrl } from '../lib/html-serializer.js';
import { createPasteHandlers } from '../editor/paste-handlers.js';
import { matchTypingTrigger } from '../editor/typing-shortcuts.js';
import { Plugin, PluginKey } from '@tiptap/pm/state';

const typingKey = new PluginKey('typingShortcuts');

/**
 * `Image` with the same URL filter the rest of the app uses.
 *
 * Pasting HTML from a web page brings its `<img>` elements along, and the
 * upstream extension keeps whatever `src` they carry — `file:///etc/passwd`
 * included, which the app's own CSP would then happily load. The serializer
 * drops anything that is not http(s) anyway, so accepting it here only ever
 * produced an image in the editor that the message would not contain.
 */
const SafeImage = Image.extend({
  parseHTML() {
    return [
      {
        tag: this.options.allowBase64 ? 'img[src]' : 'img[src]:not([src^="data:"])',
        getAttrs: (el) => {
          const src = safeUrl(el.getAttribute('src'), EDITOR_MEDIA_SCHEMES);
          return src ? { src } : false;
        },
      },
    ];
  },
});

/**
 * @param {{
 *   placeholder: string,
 *   onUpdate: (html: string, text: string) => void,
 *   t: (key: string) => string,
 *   onPasteRejected?: (reason: 'columns'|'rows'|'merged') => void,
 * }} options
 * @returns {import('@tiptap/react').Editor|null}
 */
export default function useTfrEditor({ placeholder, onUpdate, t, onPasteRejected, ctxRef, onSlash }) {
  const editorRef = { current: null };
  const slashRef = useRef(onSlash);
  slashRef.current = onSlash;
  const paste = createPasteHandlers({
    getEditor: () => editorRef.current,
    ctx: ctxRef && ctxRef.current ? ctxRef.current : { notify: () => {}, askText: async () => null, askLink: async () => null, askMedia: async () => null },
    onPasteRejected,
  });
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        codeBlock: { HTMLAttributes: { class: 'tg-pre' } },
      }),
      Underline,
      Subscript,
      Superscript,
      Highlight.configure({ multicolor: false }),
      Link.configure({ openOnClick: false, autolink: true, protocols: ['http', 'https', 'tg'] }),
      SafeImage.configure({ inline: false, allowBase64: false }),
      TaskList,
      TaskItem.configure({ nested: false }),
      Table.configure({ resizable: true }),
      TableRow,
      TableCell,
      TableHeader,
      Placeholder.configure({ placeholder }),
      Spoiler,
      InlineMath,
      PullQuote,
      QuoteAttribution,
      Details,
      Footer,
      MathBlock,
      MediaBlock,
      MediaCaption,
      GalleryBlock.configure({ t }),
      MapBlock,
      CodeBlockExit,
      AutoDir,
      Extension.create({
        name: 'typingShortcuts',
        addProseMirrorPlugins() {
          const ed = this.editor;
          return [
            new Plugin({
              key: typingKey,
              props: {
                handleDOMEvents: {
                  // ProseMirror's handleTextInput prop never fired in the
                  // browser build, so intercept beforeinput at the DOM level:
                  // '/' at line start opens the palette and is consumed.
                  beforeinput(view, event) {
                    if (event.data !== '/' || !slashRef.current) return false;
                    const { from } = view.state.selection;
                    if (view.state.doc.resolve(from).parentOffset === 0) {
                      event.preventDefault();
                      slashRef.current(ed);
                      return true;
                    }
                    return false;
                  },
                },
                handleTextInput(view, from, to, text) {
                  const $from = view.state.doc.resolve(from);
                  const blockStart = $from.start($from.depth);
                  const beforeText = view.state.doc.textBetween(blockStart, from, '\n');
                  const trigger = matchTypingTrigger(beforeText + text);
                  if (!trigger) return false;
                  // One transaction: drop the marker text, apply the block type.
                  const chain2 = ed.chain().focus();
                  chain2.deleteRange({ from: blockStart, to: from });
                  if (trigger.action === 'heading') chain2.setHeading({ level: trigger.level });
                  else if (trigger.action === 'bulletList') chain2.toggleBulletList();
                  else if (trigger.action === 'orderedList') chain2.toggleOrderedList();
                  else if (trigger.action === 'taskList') chain2.toggleTaskList();
                  else if (trigger.action === 'blockquote') chain2.toggleBlockquote();
                  else if (trigger.action === 'divider') chain2.setHorizontalRule();
                  chain2.run();
                  return true; // consumed: marker never lands in the doc
                },
              },
            }),
          ];
        },
      }),
    ],
    content: '',
    autofocus: true,
    onUpdate: ({ editor: ed }) => {
      if (onUpdate) onUpdate(ed.getHTML(), ed.getText());
    },
    editorProps: {
      attributes: { class: 'tfr-editor' },
      handlePaste: paste.handlePaste,
      handleDrop: paste.handleDrop,
    },
    onCreate: ({ editor: ed }) => { editorRef.current = ed; },
  });
  return editor;
}
