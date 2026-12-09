/**
 * App — Mini App shell.
 *
 *   ┌ header ─────────────────────────── [💾] ┐
 *   │  editor            (preview overlay)    │
 *   │ [Aa][B][list][table][link][media][Σ]    │
 *   │ (✦A)  [mode]          chars  (🗑) (➤)   │
 *   └─────────────────────────────────────────┘
 *
 * Editing and serialization run locally in the WebView. Only the final Rich
 * HTML leaves the device — through a serverless endpoint that holds the bot
 * token (see tgcloud/endpoints/*).
 *
 * @module App
 */

import { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { EditorContent } from '@tiptap/react';

import BottomBar from './components/BottomBar.jsx';
import SelectionBubble from './components/SelectionBubble.jsx';
import ContextDock from './components/ContextDock.jsx';
import { DialogProvider, useDialogs } from './components/Dialog.jsx';
import Header from './components/Header.jsx';
// Heavy panels load on first use, not at boot: first paint only needs the
// editor shell. React.lazy keeps them out of the initial app chunk.
const ToolsSheet = lazy(() => import('./components/ToolsSheet.jsx'));
const CsvWizard = lazy(() => import('./components/CsvWizard.jsx'));
const Preview = lazy(() => import('./components/Preview.jsx'));
const Settings = lazy(() => import('./components/Settings.jsx'));
import { ToastProvider, useToast } from './components/Toast.jsx';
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
import { callEndpoint, colorScheme, onThemeChanged, setClosingConfirmation, userLanguage, isTgcloudHost } from './lib/tg.js';
import { DEFAULT_LANG, DEFAULT_THEME, SUPPORTED_LANGS } from './lib/constants.js';
import { humanErrorKey, isRetryable } from './lib/errors.js';
import { limitUsage } from './lib/limits-display.js';
import { insertLink } from './editor/editor-actions.js';
import { extractOutline } from './editor/outline.js';
import { drainOutbox, enqueueOutbox } from './editor/outbox.js';
import { parseShareUrl } from './editor/share-link.js';
import { runHealthCheck } from './editor/health-check.js';
import { createSnapshotStore, snapshotHtml } from './editor/snapshots.js';

const THEME_KEY = 'tfr-theme';
const LANG_KEY = 'tfr-lang';
const RTL_KEY = 'tfr-rtl';

function Shell({ lang, onLangChange }) {
  const { t, dir } = useI18n();
  // Remove the pre-React splash as soon as the app shell mounts.
  useEffect(() => {
    const splash = document.getElementById('splash');
    if (splash) {
      splash.classList.add('splash-done');
      setTimeout(() => splash.remove(), 300);
    }
  }, []);
  // Idle-prefetch lazy panels so first open feels instant. Skipped on
  // save-data or slow connections; failures are silent by design.
  useEffect(() => {
    const conn = typeof navigator !== 'undefined' ? navigator.connection : null;
    if (conn && (conn.saveData || conn.effectiveType === '2g' || conn.effectiveType === 'slow-2g')) return undefined;
    const prefetch = () => {
      import('./components/Preview.jsx').catch(() => {});
      import('./components/ToolsSheet.jsx').catch(() => {});
      import('./components/Settings.jsx').catch(() => {});
    };
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const id = window.requestIdleCallback(prefetch, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = setTimeout(prefetch, 2000);
    return () => clearTimeout(timer);
  }, []);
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
  const [savedAt, setSavedAt] = useState(0);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [dockState, setDockState] = useState('block');
  const [blurred, setBlurred] = useState(false);
  const manualBlurRef = useRef(false);
  const [a11y, setA11y] = useState(() => {
    try { return JSON.parse(localStorage.getItem('tfr-a11y') || 'null') || { fontSize: 'normal' }; }
    catch { return { fontSize: 'normal' }; }
  });
  const [goalWords, setGoalWords] = useState(() => {
    try { return JSON.parse(localStorage.getItem('tfr-goal-words') || '0') || 0; } catch { return 0; }
  });
  const [focusSeconds, setFocusSeconds] = useState(0);
  useEffect(() => {
    if (!focusMode) return undefined;
    const id = setInterval(() => setFocusSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [focusMode]);
  const [inboxItems, setInboxItems] = useState([]);
  const [libraryItems, setLibraryItems] = useState([]);
  const [historyItems, setHistoryItems] = useState([]);
  const [scheduledItems, setScheduledItems] = useState([]);
  const [showHints, setShowHints] = useState(() => !localStorage.getItem('tfr-hints-seen'));
  const autosaveTimerRef = useRef(null);
  const sendInFlightRef = useRef(false);
  const retrySendRef = useRef(false);
  const handleSendRef = useRef(null);
  const lastPayloadRef = useRef(null);

  const tRef = useRef(t);
  tRef.current = t;

  const handleUpdate = useCallback((nextHtml, text) => {
    setHtml(nextHtml);
    setCharCount(text.length);
  }, []);

  /* ── services handed to the action registry ── */

  const notify = useCallback((key, type, params) => toast(tRef.current(key, params), type), [toast]);
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  const ctx = useMemo(() => ({ askText, askLink, askMedia, notify }), [askText, askLink, askMedia, notify]);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const paletteRef = useRef(null);
  const openPalette = useCallback(() => {
    if (paletteRef.current) paletteRef.current();
  }, []);

  const editor = useTfrEditor({
    placeholder: () => tRef.current('editor.placeholder'),
    onUpdate: handleUpdate,
    t: (key) => tRef.current(key),
    onPasteRejected: (reason) => toast(tRef.current(`toast.tablePaste.${reason}`), 'error'),
    ctxRef,
    onSlash: openPalette,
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

  // Keyboard-open: boost the editor's bottom scroll reserve so the caret
  // line can rise near the top of the shrunken pane instead of hiding
  // under the floating dock button. `visualViewport` height drops when
  // the software keyboard opens (same pattern as Sheet.jsx).
  useEffect(() => {
    const pane = () => document.querySelector('.editor-pane');
    let base = 0;
    const measure = () => {
      const el = pane();
      if (!el) return;
      base = el.getBoundingClientRect().height;
    };
    const sync = () => {
      const el = pane();
      const vv = window.visualViewport;
      if (!el || !vv) return;
      const kbOpen = vv.height < base - 120;
      el.style.setProperty('--dock-scroll-pad', kbOpen ? '45%' : '0px');
    };
    measure();
    const onResize = () => { measure(); sync(); };
    window.addEventListener('resize', onResize);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', sync);
    return () => {
      window.removeEventListener('resize', onResize);
      if (window.visualViewport) window.visualViewport.removeEventListener('resize', sync);
      const el = pane();
      if (el) el.style.removeProperty('--dock-scroll-pad');
    };
  }, []);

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
    const shared = parseShareUrl(typeof window !== 'undefined' ? window.location.href : '');
    if (shared) {
      editor.commands.setContent(shared, true);
      setSavedHtml(editor.getHTML());
      toast(tRef.current('toast.shareLoaded'), 'success');
      return;
    }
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
        if (!silent) toast(`${tRef.current('toast.draftSaveFailed')}: ${res.description || ''}`, 'error');
        return;
      }
      setSavedHtml(editor.getHTML());
      setSavedAt(Date.now());
      if (!silent) notifyRef.current('toast.draftSaved', 'success');
      if (removed > 0) notifyRef.current('toast.localMediaDropped', 'info');
    },
    [editor, settings, prefsOf, toast],
  );

  // Autosave: debounce 2s after the last edit while content differs from the
  // saved snapshot. Failures stay dirty (dot remains) and the next edit retries.
  useEffect(() => {
    if (!editor || loadedRef.current === false) return undefined;
    if (html === savedHtml) return undefined;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      saveDraft({ silent: true });
    }, 2000);
    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [html, savedHtml, editor, saveDraft]);

  useEffect(() => {
    document.body.classList.toggle('a11y-large', a11y.fontSize === 'large');
    document.body.classList.toggle('a11y-xlarge', a11y.fontSize === 'xlarge');
    document.body.classList.toggle('a11y-large-targets', !!a11y.largeTargets);
    document.body.classList.toggle('a11y-reduced-motion', !!a11y.reducedMotion);
  }, [a11y]);

  // Privacy-blur while backgrounded; unblur on return unless the user
  // blurred manually via Tools (manualBlurRef).
  useEffect(() => {
    const onVis = () => {
      if (document.hidden) setBlurred(true);
      else if (!manualBlurRef.current) setBlurred(false);
    };
    const onFocus = () => { if (!manualBlurRef.current) setBlurred(false); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  // Offline outbox: drain queued sends whenever connectivity returns.
  useEffect(() => {
    const drain = async () => {
      const { sent } = await drainOutbox((name, input) => callEndpoint(name, input));
      if (sent > 0) toast(tRef.current('toast.outboxSent'), 'success');
    };
    drain();
    window.addEventListener('online', drain);
    return () => window.removeEventListener('online', drain);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadInbox = useCallback(async () => {
    const res = await callEndpoint('listInbox');
    if (res.ok && Array.isArray(res.items)) setInboxItems(res.items);
  }, []);

  const loadLibraryAndHistory = useCallback(async () => {
    const [lib, hist] = await Promise.all([callEndpoint('listLibrary', {}), callEndpoint('listHistory', {})]);
    if (lib.ok && Array.isArray(lib.items)) setLibraryItems(lib.items);
    if (hist.ok && Array.isArray(hist.items)) setHistoryItems(hist.items);
  }, []);

  const loadScheduled = useCallback(async () => {
    const res = await callEndpoint('listScheduled', {});
    if (res.ok && Array.isArray(res.items)) setScheduledItems(res.items);
  }, []);

  const handleSchedule = useCallback(async (runAtSeconds) => {
    if (!editor) return;
    const message = serializeEditorHtml(editor.getHTML(), { inlineChecklist: true, resolveUpload });
    if (!message.html) { notify('toast.nothingToSend', 'error'); return; }
    if (message.uploads && message.uploads.length) { notify('tools.scheduledMedia', 'error'); return; }
    const health = runHealthCheck({ html: message.html, uploads: [], mode: 'rich' });
    if (health.blockers.length) { notify('dialog.healthBlockerPlaceholder', 'error'); return; }
    const idempotencyKey = `sched-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const res = await callEndpoint('scheduleSend', {
      html: message.html,
      chatId: settings.chatId || undefined,
      isRtl,
      runAt: runAtSeconds,
      idempotencyKey,
    });
    if (res.ok) { notify('toast.sent', 'success'); loadScheduled(); }
    else toast(tRef.current(humanErrorKey(res.description)), 'error');
  }, [editor, settings.chatId, isRtl, notify, toast, loadScheduled]);

  const handleCancelScheduled = useCallback(async (item) => {
    const res = await callEndpoint('cancelScheduled', { id: item.id });
    if (res.ok) loadScheduled();
    else toast(tRef.current(humanErrorKey(res.description)), 'error');
  }, [loadScheduled, toast]);

  useEffect(() => { if (toolsOpen) { loadInbox(); loadLibraryAndHistory(); loadScheduled(); } }, [toolsOpen, loadInbox, loadLibraryAndHistory, loadScheduled]);

  const applyPreset = useCallback((preset) => {
    setSettings((prev) => ({ ...prev, chatId: preset.chatId || '', businessConnectionId: preset.businessConnectionId || '' }));
    if (preset.mode) setMode(preset.mode);
    const nextRtl = !!preset.rtl;
    setIsRtl(nextRtl);
    try { localStorage.setItem(RTL_KEY, nextRtl ? '1' : '0'); } catch {}
    notify('toast.settingsSaved', 'success');
  }, [notify]);

  const dismissHints = useCallback(() => {
    localStorage.setItem('tfr-hints-seen', '1');
    setShowHints(false);
  }, []);

  const toggleRtl = useCallback(() => {
    setIsRtl((prev) => {
      notify(prev ? 'toast.rtlOff' : 'toast.rtlOn');
      return !prev;
    });
  }, [notify]);

  // Tap/click on empty editor space (below/beside the text) puts the caret
  // at the end of the doc — the whole pane is the target, not just the text.
  const handlePaneClick = useCallback((event) => {
    if (!editor) return;
    const pm = editor.view.dom;
    if (event.target !== pm && event.target !== event.currentTarget) return;
    editor.chain().focus('end').run();
  }, [editor]);

  /* ── send ── */

  const handleSend = useCallback(async () => {
    if (sendInFlightRef.current) return;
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
    // Wrong-channel sends are the most public mistake this app can make:
    // confirm any non-private destination before anything leaves the device.
    if (!privateTarget && chatId) {
      const confirmed = await confirm({
        titleKey: 'dialog.confirmTargetTitle',
        bodyKey: 'dialog.confirmTargetBody',
        bodyParams: { target: String(chatId) },
        confirmKey: 'dialog.confirmTargetConfirm',
      });
      if (!confirmed) return;
    }

    sendInFlightRef.current = true;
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

      // Pre-send health check: clean messages pass with zero friction.
      if (message.html) {
        const health = runHealthCheck({ html: message.html, uploads: message.uploads, mode });
        if (health.blockers.length) {
          const blocker = health.blockers[0];
          const body = blocker.code === 'placeholder'
            ? tRef.current('dialog.healthBlockerPlaceholder', { tokens: (blocker.tokens || []).join(', ') })
            : blocker.code;
          toast(body, 'error');
          setSending(false);
          return;
        }
        if (health.warnings.length && !retrySendRef.current) {
          const lines = health.warnings.map((w) => {
            if (w.code === 'uploadsDraft') return tRef.current('dialog.healthUploadsDraft');
            if (w.code === 'mediaCaption') return tRef.current('dialog.healthMediaCaption');
            if (w.code === 'largeTable') return tRef.current('dialog.healthLargeTable');
            return w.code;
          });
          const proceed = await confirm({
            titleKey: 'dialog.healthTitle',
            bodyKey: 'dialog.healthTitle',
            bodyParams: {},
            confirmKey: 'dialog.healthSendAnyway',
          }).catch(() => false);
          // confirm() renders only its bodyKey line; warnings also surface as a toast for clarity.
          if (lines.length) toast(lines.join(' '), 'info');
          if (!proceed) { setSending(false); return; }
        }
        // Duplicate-send guard (advisory; outbox retries bypass via retrySendRef).
        if (mode === 'rich' && !retrySendRef.current) {
          try {
            const fingerprintSource = `${message.html}\n${chatId || ''}\n${mode}`;
            let fingerprint = fingerprintSource;
            if (window.crypto && window.crypto.subtle) {
              const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(fingerprintSource));
              fingerprint = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
            }
            const raw = localStorage.getItem('tfr-last-send');
            const last = raw ? JSON.parse(raw) : null;
            const now = Date.now();
            if (last && last.fingerprint === fingerprint && now - (last.at || 0) < 10 * 60 * 1000) {
              const again = await confirm({
                titleKey: 'dialog.duplicateTitle',
                bodyKey: 'dialog.duplicateBody',
                confirmKey: 'dialog.duplicateConfirm',
              });
              if (!again) { setSending(false); return; }
            }
            localStorage.setItem('tfr-last-send', JSON.stringify({ fingerprint, at: now }));
          } catch {
            // Guard is advisory only.
          }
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
        if (!result.ok) toast(tRef.current(humanErrorKey(result.description)), 'error');
        else if (!message.html) notify('toast.checklistSent', 'success');
      }

      if (message.html) {
        let uploads = [];
        if (message.uploads.length > 0) {
          notify('toast.uploading', 'info');
          const prepared = await Promise.all(
            message.uploads.map(async (upload) => {
              const { file } = lookupUpload(upload.src);
              // Media reuse: hash the bytes; on a server hit send the stored
              // file_id instead of re-uploading base64.
              try {
                if (window.crypto && window.crypto.subtle) {
                  const buf = await file.arrayBuffer();
                  const digest = await window.crypto.subtle.digest('SHA-256', buf);
                  const sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
                  const hit = await callEndpoint('lookupMedia', { sha256, kind: upload.kind });
                  if (hit.ok && hit.fileId) return { id: upload.id, kind: upload.kind, sha256, fileId: hit.fileId };
                }
              } catch { /* fall through to bytes */ }
              return {
                id: upload.id,
                kind: upload.kind,
                name: file.name,
                mime: file.type,
                data: await fileToBase64(file),
              };
            }),
          );
          uploads = prepared;
          const encoded = uploads.reduce((sum, upload) => sum + (upload.data ? upload.data.length : 0), 0);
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
        lastPayloadRef.current = { html: message.html, chatId, mode };
        if (result.ok) {
          const sentToastKey = mode === 'draft' ? 'toast.draftSent' : mode === 'edit' ? 'toast.edited' : 'toast.sent';
          // Content deliberately stays put for follow-up edits; Undo (rich
          // sends with a server message id) deletes the just-sent message.
          toast(tRef.current(sentToastKey), 'success', {
            duration: 6000,
            actionLabel: mode === 'rich' && result.message_id ? tRef.current('toast.undoSend') : tRef.current('toast.newMessage'),
            onAction: async () => {
              if (mode === 'rich' && result.message_id) {
                const undone = await callEndpoint('deleteMessage', { chatId: chatId || undefined, messageId: result.message_id });
                if (undone.ok) notify('toast.undone', 'success');
                else toast(tRef.current(humanErrorKey(undone.description)), 'error');
                return;
              }
              if (editor) {
                editor.chain().focus().clearContent(true).run();
                setHtml('');
                setCharCount(0);
              }
            },
          });
          if (mode === 'edit' || mode === 'draft') {
            toast(tRef.current(sentToastKey), 'success', {
              duration: 6000,
              actionLabel: tRef.current('toast.newMessage'),
              onAction: () => {
                if (editor) { editor.chain().focus().clearContent(true).run(); setHtml(''); setCharCount(0); }
              },
            });
          }
        } else {
          const errorKey = humanErrorKey(result.description);
          const canRetry = isRetryable(result.description);
          if (canRetry) enqueueOutbox({ name: 'sendRich', input: { html: message.html, chatId, mode, messageId: mode === 'edit' ? settings.editId : undefined, isRtl, uploads } });
          toast(tRef.current(errorKey), 'error', canRetry ? {
            duration: 8000,
            actionLabel: tRef.current('toast.retry'),
            onAction: () => { retrySendRef.current = true; setTimeout(() => handleSendRef.current && handleSendRef.current(), 0); },
          } : {});
        }
      } else if (message.checklist.length === 0) {
        notify('toast.nothingToSend', 'error');
      }
    } catch {
      notify('toast.networkError', 'error');
    }
    sendInFlightRef.current = false;
    setSending(false);
  }, [settings, html, mode, isRtl, notify, toast, askText, confirm, editor]);
  handleSendRef.current = handleSend;

  const outline = useMemo(() => extractOutline(html), [html]);
  const stats = useMemo(() => {
    if (!editor) return { chars: charCount, blocks: 0, media: 0 };
    const message = serializeEditorHtml(html, { inlineChecklist: true, resolveUpload });
    return { chars: charCount, blocks: message.blocks || 0, media: message.media || (message.uploads ? message.uploads.length : 0) };
  }, [editor, html, charCount]);
  const usage = useMemo(() => limitUsage(stats), [stats]);

  const scrollToOutlineIndex = useCallback((index) => {
    if (!editor) return;
    let seen = -1;
    let target = null;
    editor.state.doc.descendants((node, pos) => {
      if (target !== null) return false;
      if (/^heading/.test(node.type.name)) {
        seen += 1;
        if (seen === index) target = pos + 1;
      }
      return target === null;
    });
    if (target !== null) {
      editor.chain().focus().setTextSelection(target).run();
      editor.commands.scrollIntoView();
      setOutlineOpen(false);
    }
  }, [editor]);

  const handleClear = useCallback(async () => {
    if (charCount === 0 && !html.trim()) return;
    const ok = await confirm({
      titleKey: 'dialog.clearTitle',
      bodyKey: 'dialog.clearBody',
      confirmKey: 'dialog.clearConfirm',
      danger: true,
    });
    if (!ok || !editor) return;
    try { snapshotHtml(createSnapshotStore(), editor.getHTML()); } catch { /* snapshot is best-effort */ }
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
      {!focusMode && (
        <Header
          previewOpen={previewOpen}
          isRtl={isRtl}
          dirty={dirty && charCount > 0}
          saving={savingDraft}
          savedAt={savedAt}
          outlineOpen={outlineOpen}
          focusMode={focusMode}
          onToggleOutline={() => setOutlineOpen((v) => !v)}
          onToggleFocus={() => setFocusMode(true)}
          onOpenTools={() => setToolsOpen(true)}
          onSaveDraft={() => saveDraft()}
          onToggleRtl={toggleRtl}
          onTogglePreview={() => setPreviewOpen((v) => !v)}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}
      {focusMode && (
        <div className="focus-goal" aria-live="polite">
          <span>{goalWords ? `${charCount} / ${goalWords}` : charCount} · {String(Math.floor(focusSeconds / 60)).padStart(2, '0')}:{String(focusSeconds % 60).padStart(2, '0')}</span>
          <button type="button" className="focus-exit-inline" onClick={() => setFocusMode(false)} aria-label={t('focus.exit')}>
            {t('focus.exit')}
          </button>
        </div>
      )}
      {focusMode && (
        <button type="button" className="focus-exit" onClick={() => setFocusMode(false)} aria-label={t('focus.exit')}>
          {t('focus.exit')}
        </button>
      )}

      <main className={`workspace${previewOpen ? ' with-preview' : ''}${focusMode ? ' focus-mode' : ''}${blurred ? ' privacy-blurred' : ''}`}>
        <div className="editor-pane" dir={isRtl ? 'rtl' : 'ltr'} onClick={handlePaneClick}>
          {showHints && charCount === 0 && (
            <div className="hint-strip">
              <span>{t('hints.wand')}</span>
              <span>{t('hints.slash')}</span>
              <span>{t('hints.modes')}</span>
              <button type="button" onClick={dismissHints} aria-label={t('window.close')}>×</button>
            </div>
          )}
          <EditorContent editor={editor} className="editor-surface" />
          <SelectionBubble editor={editor} ctx={ctx} suppress={!focusMode && a11y.dockEnabled !== false && (dockState === 'selection' || dockState === 'table')} />
          {!focusMode && a11y.dockEnabled !== false && (
            <ContextDock
              editor={editor}
              ctx={ctx}
              onOpenCsvWizard={() => setCsvOpen(true)}
              onStateChange={setDockState}
              onOpenTools={() => setToolsOpen(true)}
              onTogglePreview={() => setPreviewOpen((v) => !v)}
              previewOpen={previewOpen}
              onToggleOutline={() => setOutlineOpen((v) => !v)}
              outlineOpen={outlineOpen}
              onToggleFocus={() => setFocusMode(true)}
              isRtl={isRtl}
              onToggleRtl={toggleRtl}
              onSaveDraft={() => saveDraft()}
              dirty={dirty && charCount > 0}
              saving={savingDraft}
            />
          )}
        </div>
        {previewOpen && !focusMode && (
          <Suspense fallback={null}>
            <Preview html={html} isRtl={isRtl} onClose={() => setPreviewOpen(false)} />
          </Suspense>
        )}
        {outlineOpen && (
          <div className="outline-drawer" role="navigation" aria-label={t('outline.title')}>
            <div className="outline-head">
              <span>{t('outline.title')}</span>
              <button type="button" className="outline-close" onClick={() => setOutlineOpen(false)} aria-label={t('window.close')}>×</button>
            </div>
            {outline.length === 0 && <div className="outline-empty">{t('outline.empty')}</div>}
            {outline.map((item) => (
              <button
                key={item.index}
                type="button"
                className={`outline-item level-${item.level}`}
                onClick={() => scrollToOutlineIndex(item.index)}
              >
                {item.text || '…'}
              </button>
            ))}
            {outline.length > 0 && (
              <button
                type="button"
                className="outline-toc"
                onClick={() => {
                  const list = outline.map((h) => `<li>${h.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</li>`).join('');
                  editor && editor.chain().focus().insertContent(`<ul>${list}</ul>`).run();
                }}
              >
                {t('outline.insertToc')}
              </button>
            )}
          </div>
        )}
      </main>

      {!focusMode && (
        <BottomBar
          editor={editor}
          ctx={ctx}
          charCount={charCount}
          stats={stats}
          usage={usage}
          mode={mode}
          onModeChange={setMode}
          sending={sending}
          onSend={handleSend}
          onOpenSchedule={() => setToolsOpen(true)}
          onApplyPreset={applyPreset}
          onClear={handleClear}
          onPaletteRef={(fn) => { paletteRef.current = fn; }}
        />
      )}

      <Suspense fallback={null}>
      <ToolsSheet
        open={toolsOpen}
        onClose={() => { setToolsOpen(false); try { setGoalWords(JSON.parse(localStorage.getItem('tfr-goal-words') || '0') || 0); } catch {} }}
        editor={editor}
        html={html}
        onImportHtml={(text) => { if (editor) { editor.commands.setContent(text, true); notify('toast.imported', 'success'); } }}
        onToast={(msg, type) => toast(msg, type)}
        inboxItems={inboxItems}
        onInboxInsert={async (item) => {
          if (editor) editor.chain().focus().insertContent(`<p>${String(item.text || item.url || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).run();
          await callEndpoint('deleteInboxItem', { id: item.id });
          loadInbox();
        }}
        onInboxClear={async () => { await callEndpoint('clearInbox'); setInboxItems([]); }}
        libraryItems={libraryItems}
        onSaveLibrary={async (kind, name) => {
          const res = await callEndpoint('saveLibraryItem', { kind, name, html });
          if (res.ok) { toast(tRef.current('toast.librarySaved'), 'success'); loadLibraryAndHistory(); }
          else toast(tRef.current(humanErrorKey(res.description)), 'error');
        }}
        onLoadLibrary={(item) => { if (editor) { editor.commands.setContent(item.html, true); setSavedHtml(editor.getHTML()); } }}
        destination={{ chatId: settings.chatId, mode, rtl: isRtl, businessConnectionId: settings.businessConnectionId }}
        onApplyPreset={applyPreset}
        onDeleteLibraryItem={async (item) => {
          const res = await callEndpoint('deleteLibraryItem', { id: item.id });
          if (res.ok) loadLibraryAndHistory();
          else toast(tRef.current(humanErrorKey(res.description)), 'error');
        }}
        onLibraryRefresh={loadLibraryAndHistory}
        historyItems={historyItems}
        scheduledItems={scheduledItems}
        schedulingAvailable={!isTgcloudHost()}
        onSchedule={handleSchedule}
        onCancelScheduled={handleCancelScheduled}
        onScheduledRefresh={loadScheduled}
        onOpenCsvWizard={() => setCsvOpen(true)}
        onHistoryReload={(item) => { if (editor) { editor.commands.setContent(item.html, true); setSavedHtml(editor.getHTML()); } }}
        a11y={a11y}
        onA11yChange={setA11y}
        blurred={blurred}
        onToggleBlur={() => { manualBlurRef.current = !blurred; setBlurred(!blurred); }}
      />
      </Suspense>

      <Suspense fallback={null}>
      <CsvWizard
        open={csvOpen}
        editor={editor}
        onClose={() => setCsvOpen(false)}
        onToast={(msg, type) => toast(msg, type)}
      />
     </Suspense>

     <Suspense fallback={null}>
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
      </Suspense>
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
