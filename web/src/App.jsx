/**
 * App — Mini App shell.
 *
 *   ┌ header ─────────────────────────── [💾] ┐
 *   │ [Aa][B][list][table][link][media][Σ]    │
 *   │  editor            (preview overlay)    │
 *   │ (✦A)  [mode]          chars  (🗑) (➤)   │
 *   └─────────────────────────────────────────┘
 *
 * Editing and serialization run locally in the WebView. Only the final Rich
 * HTML leaves the device — through a serverless endpoint that holds the bot
 * token (see tgcloud/endpoints/*).
 *
 * @module App
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent } from '@tiptap/react';

import BottomBar from './components/BottomBar.jsx';
import { DialogProvider, useDialogs } from './components/Dialog.jsx';
import Header from './components/Header.jsx';
import Preview from './components/Preview.jsx';
import Settings from './components/Settings.jsx';
import { ToastProvider, useToast } from './components/Toast.jsx';
import TableBubble from './components/TableBubble.jsx';
import Toolbar from './components/Toolbar.jsx';
import useTfrEditor from './components/useTfrEditor.js';
import { lookupUpload, resolveUpload } from './editor/uploads.js';
import { fileToBase64, stripLocalMedia } from './editor/draft.js';
import { I18nProvider, useI18n } from './i18n/index.js';
import {
  checkChecklist,
  checkLimits,
  isPrivateChatId,
  serializeEditorHtml,
} from './lib/html-serializer.js';
import { validateRichHtml } from '@tgcloud/lib/validate.js';
import { MAX_UPLOAD_TOTAL_BYTES } from '@tgcloud/lib/limits.js';
import { callEndpoint, colorScheme, onThemeChanged, setClosingConfirmation, userLanguage } from './lib/tg.js';
import { DEFAULT_LANG, DEFAULT_THEME, SUPPORTED_LANGS } from './lib/constants.js';
import { insertLink } from './editor/editor-actions.js';

const THEME_KEY = 'tfr-theme';
const LANG_KEY = 'tfr-lang';
const RTL_KEY = 'tfr-rtl';

function Shell({ lang, onLangChange }) {
  const { t, dir } = useI18n();
  const toast = useToast();
  const { askText, askLink, askMedia, confirm } = useDialogs();

  const [theme, setTheme] = useState(
    () => localStorage.getItem(THEME_KEY) || colorScheme() || DEFAULT_THEME,
  );
  const [settings, setSettings] = useState({ chatId: '', editId: '', businessConnectionId: '', lang });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [isRtl, setIsRtl] = useState(() => localStorage.getItem(RTL_KEY) === '1');
  const [html, setHtml] = useState('');
  const [charCount, setCharCount] = useState(0);
  const [mode, setMode] = useState('rich');
  const [sending, setSending] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [savedHtml, setSavedHtml] = useState('');

  const tRef = useRef(t);
  tRef.current = t;

  const handleUpdate = useCallback((nextHtml, text) => {
    setHtml(nextHtml);
    setCharCount(text.length);
  }, []);

  const editor = useTfrEditor({
    placeholder: () => tRef.current('editor.placeholder'),
    onUpdate: handleUpdate,
    t: (key) => tRef.current(key),
    onPasteRejected: (reason) => toast(tRef.current(`toast.tablePaste.${reason}`), 'error'),
  });

  /* ── persisted preferences ── */

  useEffect(() => {
    document.body.classList.toggle('light', theme === 'light');
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  // Follow Telegram's theme until the user picks one themselves.
  useEffect(
    () =>
      onThemeChanged(() => {
        if (!localStorage.getItem(THEME_KEY) && colorScheme()) setTheme(colorScheme());
      }),
    [],
  );

  useEffect(() => {
    localStorage.setItem(LANG_KEY, lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [lang, dir]);

  useEffect(() => {
    localStorage.setItem(RTL_KEY, isRtl ? '1' : '0');
  }, [isRtl]);

  const dirty = html !== savedHtml;
  useEffect(() => {
    setClosingConfirmation(dirty && charCount > 0);
  }, [dirty, charCount]);

  /* ── draft persistence (SQLite via endpoints) ── */

  const prefsOf = useCallback(
    (s) => ({
      chatId: s.chatId || '',
      editId: s.editId || '',
      businessConnectionId: s.businessConnectionId || '',
      lang: s.lang || lang,
      rtl: isRtl,
    }),
    [lang, isRtl],
  );

  // Restore the saved draft and preferences once the editor exists.
  const loadedRef = useRef(false);
  useEffect(() => {
    if (!editor || loadedRef.current) return;
    loadedRef.current = true;
    callEndpoint('loadDraft').then((res) => {
      if (!res.ok) return;
      if (res.prefs) {
        setSettings((prev) => ({ ...prev, ...res.prefs }));
        if (res.prefs.lang && SUPPORTED_LANGS.includes(res.prefs.lang)) onLangChange(res.prefs.lang);
        if (typeof res.prefs.rtl === 'boolean') setIsRtl(res.prefs.rtl);
      }
      if (res.html) {
        editor.commands.setContent(res.html, true);
        setSavedHtml(editor.getHTML());
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  const saveDraft = useCallback(
    async ({ silent = false, nextSettings } = {}) => {
      if (!editor) return;
      const s = nextSettings || settings;
      const { html: clean, removed } = stripLocalMedia(editor.getHTML());
      setSavingDraft(true);
      const res = await callEndpoint('saveDraft', { html: clean, prefs: prefsOf(s) });
      setSavingDraft(false);
      if (!res.ok) {
        toast(`${tRef.current('toast.draftSaveFailed')}: ${res.description || ''}`, 'error');
        return;
      }
      setSavedHtml(editor.getHTML());
      if (!silent) notifyRef.current('toast.draftSaved', 'success');
      if (removed > 0) notifyRef.current('toast.localMediaDropped', 'info');
    },
    [editor, settings, prefsOf, toast],
  );

  /* ── services handed to the action registry ── */

  const notify = useCallback((key, type, params) => toast(tRef.current(key, params), type), [toast]);
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  const toggleRtl = useCallback(() => {
    setIsRtl((prev) => {
      notify(prev ? 'toast.rtlOff' : 'toast.rtlOn');
      return !prev;
    });
  }, [notify]);

  const ctx = useMemo(() => ({ askText, askLink, askMedia, notify }), [askText, askLink, askMedia, notify]);

  /* ── send ── */

  const handleSend = useCallback(async () => {
    if (!html.trim()) {
      notify('toast.nothingToSend', 'error');
      return;
    }
    if (mode === 'edit' && !settings.editId) {
      // No ID set: offer to edit the caller's own last message (server resolves it).
      const yes = await confirm({
        titleKey: 'dialog.editLastTitle',
        bodyKey: 'dialog.editLastBody',
        confirmKey: 'dialog.editLastConfirm',
        cancelKey: 'dialog.editLastCancel',
      });
      if (!yes) {
        setSettingsOpen(true);
        return;
      }
    }
    // Empty chatId = the caller's own chat with the bot (resolved server-side).
    const chatId = settings.chatId || undefined;
    const privateTarget = !chatId || isPrivateChatId(chatId);
    if (mode === 'draft' && !privateTarget) {
      notify('toast.draftPrivateOnly', 'error');
      return;
    }

    setSending(true);
    try {
      const businessId = settings.businessConnectionId || '';
      const asChecklist = !!businessId && privateTarget;
      const message = serializeEditorHtml(html, { inlineChecklist: !asChecklist, resolveUpload });

      const limits = checkLimits(message);
      if (!limits.ok) {
        notify(`toast.limit.${limits.reason}`, 'error');
        setSending(false);
        return;
      }
      if (message.uploads.length > 0 && mode !== 'rich') {
        notify('toast.uploadSendOnly', 'error');
        setSending(false);
        return;
      }
      if (message.inlinedChecklist && businessId) notify('toast.checklistPrivateOnly', 'info');

      // Reject unsupported tags / bad URLs before anything leaves the device.
      if (message.html) {
        const valid = validateRichHtml(message.html);
        if (!valid.ok) {
          toast(valid.message, 'error');
          setSending(false);
          return;
        }
      }

      if (asChecklist && message.checklist.length > 0) {
        const checked = checkChecklist(message.checklist);
        if (!checked.ok) {
          notify(`toast.checklist.${checked.reason}`, 'error');
          setSending(false);
          return;
        }
        const title = await askText({
          titleKey: 'dialog.checklistTitle',
          placeholder: tRef.current('dialog.checklistTitlePlaceholder'),
        });
        if (title === null) {
          setSending(false);
          return;
        }
        if (message.checklist.some((item) => item.done)) notify('toast.checklistDoneIgnored', 'info');
        const result = await callEndpoint('sendChecklist', {
          items: message.checklist,
          title: title.trim() || tRef.current('dialog.checklistTitleFallback'),
          businessConnectionId: businessId,
        });
        if (!result.ok) toast(`${tRef.current('toast.networkError')}: ${result.description}`, 'error');
        else if (!message.html) notify('toast.checklistSent', 'success');
      }

      if (message.html) {
        let uploads = [];
        if (message.uploads.length > 0) {
          notify('toast.uploading', 'info');
          uploads = await Promise.all(
            message.uploads.map(async (upload) => {
              const { file } = lookupUpload(upload.src);
              return {
                id: upload.id,
                kind: upload.kind,
                name: file.name,
                mime: file.type,
                data: await fileToBase64(file),
              };
            }),
          );
          // The endpoint enforces the cap on the base64 payload, so check the
          // same number here — otherwise the user waits for the whole upload
          // only to be told it was too large.
          const encoded = uploads.reduce((sum, upload) => sum + upload.data.length, 0);
          if (encoded > MAX_UPLOAD_TOTAL_BYTES) {
            notify('toast.uploadTotalTooLarge', 'error');
            setSending(false);
            return;
          }
        }
        const result = await callEndpoint('sendRich', {
          html: message.html,
          chatId,
          mode,
          messageId: mode === 'edit' ? settings.editId : undefined,
          isRtl,
          uploads,
        });
        if (result.ok) {
          notify(mode === 'draft' ? 'toast.draftSent' : mode === 'edit' ? 'toast.edited' : 'toast.sent', 'success');
        } else {
          toast(`${tRef.current('toast.networkError')}: ${result.description}`, 'error');
        }
      } else if (message.checklist.length === 0) {
        notify('toast.nothingToSend', 'error');
      }
    } catch {
      notify('toast.networkError', 'error');
    }
    setSending(false);
  }, [settings, html, mode, isRtl, notify, toast, askText]);

  const handleClear = useCallback(async () => {
    if (charCount === 0 && !html.trim()) return;
    const ok = await confirm({
      titleKey: 'dialog.clearTitle',
      bodyKey: 'dialog.clearBody',
      confirmKey: 'dialog.clearConfirm',
      danger: true,
    });
    if (!ok || !editor) return;
    editor.chain().focus().clearContent(true).run();
    setHtml('');
    setCharCount(0);
    notify('toast.cleared');
  }, [charCount, html, confirm, editor, notify]);

  /* ── shortcuts (desktop Telegram) ── */

  useEffect(() => {
    const onKeyDown = (event) => {
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      if (event.key === 'Enter') {
        if (editor && editor.isActive('codeBlock')) return;
        event.preventDefault();
        handleSend();
      } else if (event.key.toLowerCase() === 's') {
        event.preventDefault();
        saveDraft();
      } else if (!event.shiftKey && event.key.toLowerCase() === 'p') {
        event.preventDefault();
        setPreviewOpen((v) => !v);
      } else if (event.key.toLowerCase() === 'k' && editor) {
        event.preventDefault();
        insertLink(editor, ctx);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSend, saveDraft, editor, ctx]);

  return (
    <>
      <Header
        previewOpen={previewOpen}
        isRtl={isRtl}
        dirty={dirty && charCount > 0}
        saving={savingDraft}
        onSaveDraft={() => saveDraft()}
        onToggleRtl={toggleRtl}
        onTogglePreview={() => setPreviewOpen((v) => !v)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <Toolbar editor={editor} ctx={ctx} />

      <main className={`workspace${previewOpen ? ' with-preview' : ''}`}>
        <div className="editor-pane" dir={isRtl ? 'rtl' : 'ltr'}>
          <EditorContent editor={editor} />
          <TableBubble editor={editor} />
        </div>
        {previewOpen && <Preview html={html} isRtl={isRtl} onClose={() => setPreviewOpen(false)} />}
      </main>

      <BottomBar
        editor={editor}
        ctx={ctx}
        charCount={charCount}
        mode={mode}
        onModeChange={setMode}
        sending={sending}
        onSend={handleSend}
        onClear={handleClear}
      />

      <Settings
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onSaved={(next) => {
          setSettings(next);
          saveDraft({ silent: true, nextSettings: next });
          notify('toast.settingsSaved', 'success');
        }}
        theme={theme}
        onThemeChange={(value) => {
          localStorage.setItem(THEME_KEY, value);
          setTheme(value);
        }}
        lang={lang}
        onLangChange={onLangChange}
      />
    </>
  );
}

function initialLang() {
  const stored = localStorage.getItem(LANG_KEY);
  if (stored && SUPPORTED_LANGS.includes(stored)) return stored;
  return userLanguage() === 'fa' ? 'fa' : DEFAULT_LANG;
}

export default function App() {
  const [lang, setLang] = useState(initialLang);

  return (
    <I18nProvider lang={lang}>
      <ToastProvider>
        <DialogProvider>
          <Shell lang={lang} onLangChange={setLang} />
        </DialogProvider>
      </ToastProvider>
    </I18nProvider>
  );
}
