/**
 * Dialog — promise-based panels replacing the browser `prompt()` / `confirm()`
 * (blocked in Electron and visually foreign).
 *
 * Four kinds:
 *   askText({ titleKey, placeholder|placeholderKey, value }) → Promise<string|null>
 *   askLink({ text, url })                     → Promise<{text, url}|null>
 *   askMedia({ titleKey, placeholder, accept }) → Promise<{ url } | { file } | null>
 *   confirm({ titleKey, bodyKey, confirmKey }) → Promise<boolean>
 *
 * @module components/Dialog
 */

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { FORMULA_SNIPPETS, insertSnippetAt } from '../editor/formula-pad.js';
import { withinOpenGuard } from '../lib/dismiss.js';
import { useI18n } from '../i18n/index.js';

const DialogContext = createContext(null);

/**
 * Access the dialog helpers.
 * @returns {{
 *   askText: (opts?: object) => Promise<string|null>,
 *   askLink: (opts?: object) => Promise<{text: string, url: string}|null>,
 *   askMedia: (opts?: object) => Promise<{url: string}|{file: File}|null>,
 *   confirm: (opts?: object) => Promise<boolean>,
 * }}
 */
export function useDialogs() {
  const ctx = useContext(DialogContext);
  if (!ctx) throw new Error('useDialogs must be used within DialogProvider');
  return ctx;
}

/**
 * Provider rendering the active dialog.
 * @param {{ children: React.ReactNode }} props
 */
export function DialogProvider({ children }) {
  const { t } = useI18n();
  const [dialog, setDialog] = useState(null);
  const [value, setValue] = useState('');
  const [linkText, setLinkText] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const firstFieldRef = useRef(null);
  const fileInputRef = useRef(null);
  const openedAtRef = useRef(0);
  useEffect(() => { if (dialog) openedAtRef.current = Date.now(); }, [dialog]);

  const askText = useCallback(
    (options = {}) =>
      new Promise((resolve) => {
        setValue(options.value || '');
        setDialog({ kind: 'text', options, resolve });
      }),
    [],
  );

  const askMedia = useCallback(
    (options = {}) =>
      new Promise((resolve) => {
        setValue('');
        setDialog({ kind: 'media', options, resolve });
      }),
    [],
  );

  const askFiles = useCallback(
    (options = {}) =>
      new Promise((resolve) => {
        setDialog({ kind: 'files', options, resolve });
      }),
    [],
  );

  const askLink = useCallback(
    (options = {}) =>
      new Promise((resolve) => {
        setLinkText(options.text || '');
        setLinkUrl(options.url || '');
        setDialog({ kind: 'link', options, resolve });
      }),
    [],
  );

  const confirm = useCallback(
    (options = {}) =>
      new Promise((resolve) => {
        setDialog({ kind: 'confirm', options, resolve });
      }),
    [],
  );

  const finish = useCallback(
    (result) => {
      if (dialog) dialog.resolve(result);
      setDialog(null);
      setValue('');
      setLinkText('');
      setLinkUrl('');
      setDragOver(false);
    },
    [dialog],
  );

  /** The value a cancel/dismiss resolves to, per dialog kind. */
  const cancelled = dialog && dialog.kind === 'confirm' ? false : null;

  /** The value the confirm button resolves to, per dialog kind. */
  const accept = () => {
    if (!dialog) return;
    if (dialog.kind === 'confirm') finish(true);
    else if (dialog.kind === 'media') {
      // A typed URL; a chosen or dropped file resolves on its own (pickFile).
      if (!value.trim()) return;
      finish({ url: value });
    } else if (dialog.kind === 'link') {
      if (!linkUrl.trim()) return;
      finish({ text: linkText, url: linkUrl });
    } else {
      // An empty field resolves to '', not null. `null` means "cancelled", and
      // the two are not the same answer: callers that edit an existing value —
      // a media caption, its credit, a quote's attribution — read `null` as
      // "leave it alone", so collapsing the two made those impossible to clear
      // once set. Callers that only want a new value still test for falsy and
      // are unaffected.
      finish(value);
    }
  };

  /** A chosen or dropped file resolves the dialog at once. */
  const pickFile = (file) => {
    if (file) finish({ file });
  };

  const pickFiles = (fileList) => {
    const files = fileList ? Array.from(fileList) : [];
    if (files.length) finish({ files });
  };

  useEffect(() => {
    if (dialog && firstFieldRef.current) firstFieldRef.current.focus();
  }, [dialog]);

  useEffect(() => {
    if (!dialog) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(cancelled);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [dialog, finish, cancelled]);

  return (
    <DialogContext.Provider value={{ askText, askLink, askMedia, confirm, askFiles }}>
      {children}

      {dialog && (
        <div
          className="overlay"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget && !withinOpenGuard(openedAtRef.current, Date.now())) finish(cancelled);
          }}
        >
          <div className={`dialog${dialog.kind === 'confirm' ? ' dialog-confirm' : ''}`}>
            <div className="dialog-title">
              {t(
                dialog.kind === 'link'
                  ? 'link.create'
                  : dialog.options.titleKey || 'dialog.ok',
              )}
            </div>

            {dialog.kind === 'text' && (
              <>
                <input
                  ref={firstFieldRef}
                  className="dialog-input"
                  type="text"
                  value={value}
                  placeholder={
                    dialog.options.placeholderKey
                      ? t(dialog.options.placeholderKey)
                      : dialog.options.placeholder || ''
                  }
                  onChange={(event) => setValue(event.target.value)}
                  onKeyDown={(event) => event.key === 'Enter' && accept()}
                />
                {dialog.options.formulaPad && (
                  <div className="formula-pad">
                    {FORMULA_SNIPPETS.map((s) => (
                      <button
                        key={s.label}
                        type="button"
                        className="formula-chip"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                          const input = firstFieldRef.current;
                          const caret = input && typeof input.selectionStart === 'number' ? input.selectionStart : value.length;
                          const out = insertSnippetAt(value, caret, s.insert);
                          setValue(out.value);
                          requestAnimationFrame(() => {
                            if (input) { input.focus(); input.setSelectionRange(out.caret, out.caret); }
                          });
                        }}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {dialog.kind === 'media' && (
              <>
                <input
                  ref={firstFieldRef}
                  className="dialog-input"
                  type="text"
                  value={value}
                  placeholder={dialog.options.placeholder || ''}
                  onChange={(event) => setValue(event.target.value)}
                  onKeyDown={(event) => event.key === 'Enter' && accept()}
                />
                <div
                  className={`dialog-drop${dragOver ? ' over' : ''}`}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragOver(false);
                    pickFile(event.dataTransfer.files && event.dataTransfer.files[0]);
                  }}
                >
                  <button
                    type="button"
                    className="dialog-btn"
                    onClick={() => fileInputRef.current && fileInputRef.current.click()}
                  >
                    {t('media.chooseFile')}
                  </button>
                  <span className="dialog-drop-hint">{t('media.dropHint')}</span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    hidden
                    multiple={!!dialog.options.multiple}
                    accept={dialog.options.accept}
                    onChange={(event) => {
                      if (dialog.options.multiple) pickFiles(event.target.files);
                      else pickFile(event.target.files && event.target.files[0]);
                    }}
                  />
                </div>
              </>
            )}

            {dialog.kind === 'files' && (
              <div className="dialog-body">
                <p>{dialog.options.descriptionKey ? t(dialog.options.descriptionKey) : ''}</p>
                <button
                  type="button"
                  className="dialog-btn"
                  onClick={() => fileInputRef.current && fileInputRef.current.click()}
                >
                  {t('media.chooseFile')}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  hidden
                  multiple
                  accept={dialog.options.accept}
                  onChange={(event) => pickFiles(event.target.files)}
                />
              </div>
            )}

            {dialog.kind === 'link' && (
              <div className="dialog-fields">
                <label htmlFor="link-text">{t('link.text')}</label>
                <input
                  ref={firstFieldRef}
                  id="link-text"
                  className="dialog-input"
                  type="text"
                  value={linkText}
                  placeholder={t('link.textPlaceholder')}
                  onChange={(event) => setLinkText(event.target.value)}
                  onKeyDown={(event) => event.key === 'Enter' && accept()}
                />
                <label htmlFor="link-url">{t('link.url')}</label>
                <input
                  id="link-url"
                  className="dialog-input"
                  type="text"
                  value={linkUrl}
                  placeholder="https://t.me/…"
                  onChange={(event) => setLinkUrl(event.target.value)}
                  onKeyDown={(event) => event.key === 'Enter' && accept()}
                />
              </div>
            )}

            {dialog.kind === 'confirm' && (
              <div className="dialog-body">{t(dialog.options.bodyKey || '')}</div>
            )}

            <div className="dialog-actions">
              <button type="button" className="dialog-btn" onClick={() => finish(cancelled)}>
                {(dialog.options.cancelKey ? t(dialog.options.cancelKey) : t('dialog.cancel'))}
              </button>
              <button
                type="button"
                className={`dialog-btn primary${dialog.options.danger ? ' danger' : ''}`}
                disabled={
                  (dialog.kind === 'link' && !linkUrl.trim()) ||
                  (dialog.kind === 'media' && !value.trim())
                }
                onClick={accept}
              >
                {t(
                  dialog.kind === 'link'
                    ? 'link.createBtn'
                    : dialog.options.confirmKey || 'dialog.ok',
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </DialogContext.Provider>
  );
}
