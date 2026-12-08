/**
 * ToolsSheet — one sheet for the wave-2/3 utilities: HTML/CSV import-export,
 * shareable link, signature/snippets, media manager, inbox (phase 3 hook),
 * shortcuts help, accessibility, privacy blur.
 *
 * Props are deliberately flat callbacks so App owns all state/endpoint logic.
 */
import { useRef, useState } from 'react';
import { CloseIcon } from './Icons.jsx';
import { useI18n } from '../i18n/index.js';
import { csvToTableHtml } from '../editor/csv-table.js';
import { buildShareUrl } from '../editor/share-link.js';

const SIGNATURE_KEY = 'tfr-signature';
const SNIPPETS_KEY = 'tfr-snippets';
const A11Y_KEY = 'tfr-a11y';

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export default function ToolsSheet({
  open,
  onClose,
  editor,
  html,
  onImportHtml,
  onToast,
  inboxItems,
  onInboxInsert,
  onInboxClear,
  libraryItems,
  onSaveLibrary,
  onLoadLibrary,
  onLibraryRefresh,
  historyItems,
  onHistoryReload,
  a11y,
  onA11yChange,
  blurred,
  onToggleBlur,
}) {
  const { t } = useI18n();
  const fileRef = useRef(null);
  const csvRef = useRef(null);
  const [signature, setSignature] = useState(() => loadJson(SIGNATURE_KEY, ''));
  const [libraryName, setLibraryName] = useState('');
  const [snippets, setSnippets] = useState(() => loadJson(SNIPPETS_KEY, []));
  const [snippetDraft, setSnippetDraft] = useState('');
  if (!open) return null;

  const download = (name, content, type) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const importFile = async (file, mode) => {
    if (!file) return;
    try {
      const text = await file.text();
      if (mode === 'csv') {
        const table = csvToTableHtml(text);
        if (!table) { onToast(t('tools.csvEmpty'), 'error'); return; }
        if (!editor) { onToast(t('tools.csvEmpty'), 'error'); return; }
        editor.chain().focus().insertContent(table).run();
        onToast(t('tools.csvImported'), 'success');
        onClose();
        return;
      }
      onImportHtml(text);
      onClose();
    } catch {
      onToast(t('tools.csvEmpty'), 'error');
    }
  };

  const savePrefs = (next) => {
    localStorage.setItem(A11Y_KEY, JSON.stringify(next));
    onA11yChange(next);
  };

  return (
    <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="sheet">
        <div className="sheet-head">
          <h3>{t('tools.title')}</h3>
          <button type="button" className="sheet-close" onClick={onClose} aria-label={t('window.close')}>
            <CloseIcon />
          </button>
        </div>
        <div className="sheet-body">
          <div className="sheet-section">{t('tools.files')}</div>
          <div className="tools-row">
            <button type="button" className="dialog-btn" onClick={() => download('draft.html', html || '', 'text/html')}>
              {t('tools.exportHtml')}
            </button>
            <button type="button" className="dialog-btn" onClick={() => fileRef.current && fileRef.current.click()}>
              {t('tools.importHtml')}
            </button>
            <input
              ref={fileRef}
              type="file"
              hidden
              accept=".html,.htm,text/html"
              onChange={(event) => { importFile(event.target.files && event.target.files[0], 'html'); event.target.value = ''; }}
            />
            <button type="button" className="dialog-btn" onClick={() => csvRef.current && csvRef.current.click()}>
              {t('tools.importCsv')}
            </button>
            <input
              ref={csvRef}
              type="file"
              hidden
              accept=".csv,text/csv"
              onChange={(event) => { importFile(event.target.files && event.target.files[0], 'csv'); event.target.value = ''; }}
            />
          </div>

          <div className="sheet-section">{t('tools.share')}</div>
          <div className="tools-row">
            <button
              type="button"
              className="dialog-btn"
              onClick={async () => {
                const url = buildShareUrl(html || '');
                if (!url) { onToast(t('tools.shareTooLarge'), 'error'); return; }
                try {
                  await navigator.clipboard.writeText(url);
                  onToast(t('tools.shareCopied'), 'success');
                } catch {
                  onToast(t('tools.shareFailed'), 'error');
                }
              }}
            >
              {t('tools.copyShareLink')}
            </button>
          </div>
          <p className="sheet-note">{t('tools.shareHelp')}</p>

          <div className="sheet-section">{t('tools.signature')}</div>
          <textarea
            className="dialog-input tools-textarea"
            value={signature}
            placeholder={t('tools.signaturePlaceholder')}
            onChange={(event) => setSignature(event.target.value)}
            onBlur={() => localStorage.setItem(SIGNATURE_KEY, JSON.stringify(signature))}
          />
          <div className="tools-row">
            <button
              type="button"
              className="dialog-btn"
              disabled={!signature.trim()}
              onClick={() => {
                editor && editor.chain().focus().insertContent(`<p>${signature.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`).run();
              }}
            >
              {t('tools.insertSignature')}
            </button>
          </div>

          <div className="sheet-section">{t('tools.snippets')}</div>
          <div className="tools-row">
            <input
              className="dialog-input"
              value={snippetDraft}
              placeholder={t('tools.snippetPlaceholder')}
              onChange={(event) => setSnippetDraft(event.target.value)}
            />
            <button
              type="button"
              className="dialog-btn"
              disabled={!snippetDraft.trim()}
              onClick={() => {
                const next = [...snippets, snippetDraft.trim()];
                setSnippets(next);
                localStorage.setItem(SNIPPETS_KEY, JSON.stringify(next));
                setSnippetDraft('');
              }}
            >
              {t('tools.addSnippet')}
            </button>
          </div>
          {snippets.map((snippet, i) => (
            <div key={`${i}-${snippet.slice(0, 12)}`} className="tools-row">
              <span className="tools-snippet">{snippet}</span>
              <button
                type="button"
                className="dialog-btn"
                onClick={() => editor && editor.chain().focus().insertContent(`<p>${snippet.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).run()}
              >
                {t('tools.insert')}
              </button>
              <button
                type="button"
                className="dialog-btn danger"
                onClick={() => {
                  const next = snippets.filter((_, j) => j !== i);
                  setSnippets(next);
                  localStorage.setItem(SNIPPETS_KEY, JSON.stringify(next));
                }}
              >
                {t('tools.delete')}
              </button>
            </div>
          ))}

          {inboxItems && (
            <>
              <div className="sheet-section">{t('inbox.title')}</div>
              {inboxItems.length === 0 && <p className="sheet-note">{t('inbox.empty')}</p>}
              {inboxItems.map((item) => (
                <div key={item.id} className="tools-row">
                  <span className="tools-snippet">{String(item.text || item.url || '').slice(0, 120)}</span>
                  <button type="button" className="dialog-btn" onClick={() => onInboxInsert(item)}>{t('tools.insert')}</button>
                </div>
              ))}
              {inboxItems.length > 0 && (
                <button type="button" className="dialog-btn danger" onClick={onInboxClear}>{t('inbox.clear')}</button>
              )}
            </>
          )}

          <div className="sheet-section">{t('library.title')}</div>
          <div className="tools-row">
            <input
              className="dialog-input"
              value={libraryName}
              placeholder={t('library.namePlaceholder')}
              onChange={(event) => setLibraryName(event.target.value)}
            />
            <button type="button" className="dialog-btn" disabled={!libraryName.trim()} onClick={() => onSaveLibrary('template', libraryName.trim())}>
              {t('library.saveTemplate')}
            </button>
            <button type="button" className="dialog-btn" disabled={!libraryName.trim()} onClick={() => onSaveLibrary('draft', libraryName.trim())}>
              {t('library.saveDraftNamed')}
            </button>
            <button type="button" className="dialog-btn" onClick={onLibraryRefresh}>{t('library.refresh')}</button>
          </div>
          {(libraryItems || []).map((item) => (
            <div key={item.id} className="tools-row">
              <span className="tools-snippet">{item.kind}: {item.name}</span>
              <button type="button" className="dialog-btn" onClick={() => onLoadLibrary(item)}>{t('library.load')}</button>
            </div>
          ))}
          <div className="sheet-section">{t('history.title')}</div>
          {(historyItems || []).length === 0 && <p className="sheet-note">{t('history.empty')}</p>}
          {(historyItems || []).map((item) => (
            <div key={item.id} className="tools-row">
              <span className="tools-snippet">{String(item.html || '').replace(/<[^>]*>/g, '').slice(0, 100)}</span>
              <button type="button" className="dialog-btn" onClick={() => onHistoryReload(item)}>{t('history.reload')}</button>
            </div>
          ))}

          <div className="sheet-section">{t('tools.privacy')}</div>
          <div className="tools-row">
            <button type="button" className={`dialog-btn${blurred ? ' primary' : ''}`} onClick={onToggleBlur}>
              {blurred ? t('privacy.shown') : t('privacy.blurred')}
            </button>
          </div>

          <div className="sheet-section">{t('tools.accessibility')}</div>
          <label htmlFor="a11y-size">{t('a11y.fontSize')}</label>
          <select
            id="a11y-size"
            value={a11y.fontSize}
            onChange={(event) => savePrefs({ ...a11y, fontSize: event.target.value })}
          >
            <option value="normal">{t('a11y.normal')}</option>
            <option value="large">{t('a11y.large')}</option>
            <option value="xlarge">{t('a11y.xlarge')}</option>
          </select>
          <label className="tools-check">
            <input
              type="checkbox"
              checked={!!a11y.largeTargets}
              onChange={(event) => savePrefs({ ...a11y, largeTargets: event.target.checked })}
            />
            {t('a11y.largeTargets')}
          </label>
          <label className="tools-check">
            <input
              type="checkbox"
              checked={!!a11y.reducedMotion}
              onChange={(event) => savePrefs({ ...a11y, reducedMotion: event.target.checked })}
            />
            {t('a11y.reducedMotion')}
          </label>

          <div className="sheet-section">{t('tools.shortcuts')}</div>
          <div className="tools-shortcuts">
            <p>Ctrl+B / Ctrl+I / Ctrl+U — {t('shortcut.format')}</p>
            <p>Ctrl+K — {t('shortcut.link')}</p>
            <p>Ctrl+S — {t('shortcut.save')}</p>
            <p>Ctrl+Enter — {t('shortcut.send')}</p>
            <p>Ctrl+P — {t('shortcut.preview')}</p>
            <p>/ — {t('shortcut.slash')}</p>
            <p># / - / 1. / &gt; — {t('shortcut.typing')}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
