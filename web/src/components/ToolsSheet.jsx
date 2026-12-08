/**
 * ToolsSheet — one sheet for the wave-2/3 utilities: HTML/CSV import-export,
 * shareable link, signature/snippets, media manager, inbox (phase 3 hook),
 * shortcuts help, accessibility, privacy blur.
 *
 * Props are deliberately flat callbacks so App owns all state/endpoint logic.
 */
import { useEffect, useRef, useState } from 'react';
import { withinOpenGuard } from '../lib/dismiss.js';
import { CloseIcon } from './Icons.jsx';
import { useI18n } from '../i18n/index.js';
import { csvToWizardHtml, detectHeaderRow, parseCsvWithDelimiter } from '../editor/csv-table.js';
import { buildShareUrl } from '../editor/share-link.js';
import { editorHtmlToMarkdown } from '../editor/markdown-export.js';
import { createSnapshotStore, listSnapshots, snapshotHtml, removeSnapshot } from '../editor/snapshots.js';
import { callEndpoint } from '../lib/tg.js';
import { createPresetStore, listPresets, savePreset, deletePreset } from '../editor/presets.js';
import { createLibraryMetaStore, getLibraryMeta, setLibraryMeta, listFolders, filterLibraryItems } from '../editor/library-meta.js';
import { extractPlaceholders, applyPlaceholdersText } from '../editor/placeholders.js';
import { createNoteStore, addNote, listNotes, removeNote, findNotesForHtml } from '../editor/margin-notes.js';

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
  destination,
  onApplyPreset,
  onDeleteLibraryItem,
  scheduledItems,
  schedulingAvailable,
  onSchedule,
  onCancelScheduled,
  onScheduledRefresh,
}) {
  const { t } = useI18n();
  const fileRef = useRef(null);
  const csvRef = useRef(null);
  const [signature, setSignature] = useState(() => loadJson(SIGNATURE_KEY, ''));
  const [libraryName, setLibraryName] = useState('');
  const [snippets, setSnippets] = useState(() => loadJson(SNIPPETS_KEY, []));
  const [snippetDraft, setSnippetDraft] = useState('');
  const [csvWizard, setCsvWizard] = useState(null);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [matchCount, setMatchCount] = useState(0);
  const [snapshots, setSnapshots] = useState(() => listSnapshots(createSnapshotStore()));
  const [linkUrl, setLinkUrl] = useState('');
  const [linkCard, setLinkCard] = useState(null);
  const [goalWords, setGoalWords] = useState(() => loadJson('tfr-goal-words', 0));
  const [presets, setPresets] = useState(() => listPresets(createPresetStore()));
  const [presetDraftName, setPresetDraftName] = useState('');
  const [placeholderValues, setPlaceholderValues] = useState({});
  const [libraryQuery, setLibraryQuery] = useState('');
  const [libraryFolder, setLibraryFolder] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [notes, setNotes] = useState(() => listNotes(createNoteStore()));
  const [scheduleWhen, setScheduleWhen] = useState('');
  const openedAtRef = useRef(0);
  useEffect(() => { if (open) openedAtRef.current = Date.now(); }, [open]);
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

  const refreshSnapshots = () => setSnapshots(listSnapshots(createSnapshotStore()));

  const takeSnapshot = (labelHtml) => {
    const store = createSnapshotStore();
    snapshotHtml(store, labelHtml !== undefined ? labelHtml : (editor ? editor.getHTML() : html || ''));
    refreshSnapshots();
  };

  const wizardPreview = (w) => {
    if (!w) return null;
    const rows = parseCsvWithDelimiter(w.text, w.delimiter || undefined);
    return csvToWizardHtml(w.text, {
      delimiter: w.delimiter || undefined,
      headerRow: w.headerRow,
      dropEmptyColumns: w.dropEmptyColumns,
      normalizeDigits: w.normalizeDigits,
    }) && { rows, headerRow: w.headerRow };
  };

  const insertFromWizard = () => {
    if (!csvWizard || !editor) return;
    const out = csvToWizardHtml(csvWizard.text, {
      delimiter: csvWizard.delimiter || undefined,
      headerRow: csvWizard.headerRow,
      dropEmptyColumns: csvWizard.dropEmptyColumns,
      normalizeDigits: csvWizard.normalizeDigits,
    });
    if (!out.html) { onToast(t('tools.csvEmpty'), 'error'); return; }
    editor.chain().focus().insertContent(out.html).run();
    onToast(t('tools.csvImported'), 'success');
    setCsvWizard(null);
    onClose();
  };

  const importFile = async (file, mode) => {
    if (!file) return;
    try {
      const text = await file.text();
      if (mode === 'csv') {
        if (!editor) { onToast(t('tools.csvEmpty'), 'error'); return; }
        const rows = parseCsvWithDelimiter(text);
        if (!rows.length) { onToast(t('tools.csvEmpty'), 'error'); return; }
        setCsvWizard({
          text,
          delimiter: '',
          headerRow: detectHeaderRow(rows),
          dropEmptyColumns: false,
          normalizeDigits: true,
        });
        return;
      }
      onImportHtml(text);
      onClose();
    } catch {
      onToast(t('tools.csvEmpty'), 'error');
    }
  };

  const countMatches = (needle) => {
    if (!needle) return 0;
    const text = editor ? editor.getText() : '';
    return text.split(needle).length - 1;
  };

  const replaceAll = () => {
    if (!editor || !findText) return;
    const replacements = [];
    editor.state.doc.descendants((node, pos) => {
      if (!node.isText) return;
      const text = node.text || '';
      let idx = text.indexOf(findText);
      while (idx !== -1) {
        replacements.push({ from: pos + idx, to: pos + idx + findText.length });
        idx = text.indexOf(findText, idx + findText.length);
      }
    });
    if (!replacements.length) { setMatchCount(0); return; }
    const chain = editor.chain().focus();
    for (let i = replacements.length - 1; i >= 0; i -= 1) {
      chain.deleteRange(replacements[i]).insertContent(replaceText);
    }
    chain.run();
    setMatchCount(0);
    onToast(t('tools.csvImported') && t('tools.matches', { count: replacements.length }), 'success');
  };

  const fetchLinkCard = async () => {
    const url = linkUrl.trim();
    if (!url) return;
    const res = await callEndpoint('linkCard', { url });
    if (!res.ok || !res.card) { onToast(t('tools.linkCardFailed'), 'error'); setLinkCard(null); return; }
    setLinkCard(res.card);
  };

  const insertLinkCard = () => {
    if (!editor || !linkCard) return;
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const title = esc(linkCard.title || linkCard.url);
    const desc = esc(linkCard.description || '');
    const url = esc(linkCard.url || '');
    const img = linkCard.image ? `<img src="${esc(linkCard.image)}" alt="">` : '';
    editor.chain().focus().insertContent(`<blockquote><p><a href="${url}">${title}</a></p>${desc ? `<p>${desc}</p>` : ''}</blockquote>${img}`).run();
    setLinkCard(null);
    setLinkUrl('');
    onClose();
  };

  const copyRich = async () => {
    try {
      const htmlContent = html || '';
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard && navigator.clipboard.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([htmlContent], { type: 'text/html' }),
            'text/plain': new Blob([editor ? editor.getText() : ''], { type: 'text/plain' }),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(editor ? editor.getText() : '');
      }
      onToast(t('tools.copyRichDone'), 'success');
    } catch {
      onToast(t('tools.copyRichFailed'), 'error');
    }
  };

  const savePrefs = (next) => {
    localStorage.setItem(A11Y_KEY, JSON.stringify(next));
    onA11yChange(next);
  };

  const refreshPresets = () => setPresets(listPresets(createPresetStore()));
  const refreshNotes = () => setNotes(listNotes(createNoteStore()));

  const saveCurrentPreset = () => {
    const name = presetDraftName.trim();
    if (!name || !destination) return;
    savePreset(createPresetStore(), {
      name,
      chatId: destination.chatId || '',
      mode: destination.mode || 'rich',
      rtl: !!destination.rtl,
      businessConnectionId: destination.businessConnectionId || '',
    });
    setPresetDraftName('');
    refreshPresets();
  };

  const applyPlaceholdersToEditor = () => {
    if (!editor) return;
    const text = editor.getText();
    const out = applyPlaceholdersText(text, placeholderValues);
    if (out.text === text) return;
    // Replace as plain text inside the document by rebuilding paragraphs from
    // the current text — values are escaped by the text-node replacement path
    // in TipTap's insertContent for text nodes, but HTML strings would parse,
    // so we insert a text node object instead.
    const replacements = [];
    editor.state.doc.descendants((node, pos) => {
      if (!node.isText) return;
      let current = node.text || '';
      for (const [name, value] of Object.entries(placeholderValues)) {
        if (value === undefined || value === null || value === '') continue;
        let idx = current.indexOf(`{{${name}}}`);
        while (idx !== -1) {
          replacements.push({ from: pos + idx, to: pos + idx + name.length + 4, value: String(value) });
          idx = current.indexOf(`{{${name}}}`, idx + name.length + 4);
        }
        const spaced = `{{ ${name} }}`;
        idx = current.indexOf(spaced);
        while (idx !== -1) {
          replacements.push({ from: pos + idx, to: pos + idx + spaced.length, value: String(value) });
          idx = current.indexOf(spaced, idx + spaced.length);
        }
      }
    });
    if (!replacements.length) return;
    const chain = editor.chain().focus();
    for (let i = replacements.length - 1; i >= 0; i -= 1) {
      chain.deleteRange(replacements[i]).insertContent({ type: 'text', text: replacements[i].value });
    }
    chain.run();
    onToast(t('tools.placeholdersApply'), 'success');
  };

  const addMarginNote = () => {
    if (!editor || !noteDraft.trim()) return;
    const { from, to } = editor.state.selection;
    const excerpt = editor.state.doc.textBetween(from, to, ' ').trim().slice(0, 120);
    if (!excerpt) return;
    addNote(createNoteStore(), { excerpt, note: noteDraft.trim(), occurrence: 0 });
    setNoteDraft('');
    refreshNotes();
  };

  const onBackdropPointerDown = (event) => {
    if (event.target !== event.currentTarget) return;
    if (withinOpenGuard(openedAtRef.current, Date.now())) return;
    onClose();
  };

  return (
    <div className="overlay" onPointerDown={onBackdropPointerDown}>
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
            <button type="button" className="dialog-btn" onClick={() => download('draft.md', editorHtmlToMarkdown(html || ''), 'text/markdown')}>
              {t('tools.exportMarkdown')}
            </button>
            <button type="button" className="dialog-btn" onClick={copyRich}>
              {t('tools.copyRich')}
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

          {csvWizard && (() => {
            const preview = wizardPreview(csvWizard);
            const out = csvToWizardHtml(csvWizard.text, {
              delimiter: csvWizard.delimiter || undefined,
              headerRow: csvWizard.headerRow,
              dropEmptyColumns: csvWizard.dropEmptyColumns,
              normalizeDigits: csvWizard.normalizeDigits,
            });
            const rows = preview ? preview.rows : [];
            return (
              <div className="tools-wizard">
                <div className="sheet-section">{t('tools.csvWizard')}</div>
                <div className="tools-row">
                  <label>{t('tools.csvDelimiter')}</label>
                  <select value={csvWizard.delimiter} onChange={(e) => setCsvWizard({ ...csvWizard, delimiter: e.target.value })}>
                    <option value="">{t('tools.csvAuto')}</option>
                    <option value=",">,</option>
                    <option value=";">;</option>
                    <option value="\t">Tab</option>
                  </select>
                  <label>{t('tools.csvHeaderRow')}</label>
                  <input
                    className="dialog-input"
                    type="number"
                    min="0"
                    max={Math.max(0, rows.length - 1)}
                    value={csvWizard.headerRow}
                    onChange={(e) => setCsvWizard({ ...csvWizard, headerRow: Number(e.target.value) || 0 })}
                  />
                </div>
                <label className="tools-check">
                  <input type="checkbox" checked={csvWizard.dropEmptyColumns} onChange={(e) => setCsvWizard({ ...csvWizard, dropEmptyColumns: e.target.checked })} />
                  {t('tools.csvDropEmpty')}
                </label>
                <label className="tools-check">
                  <input type="checkbox" checked={csvWizard.normalizeDigits} onChange={(e) => setCsvWizard({ ...csvWizard, normalizeDigits: e.target.checked })} />
                  {t('tools.csvNormalizeDigits')}
                </label>
                {out.warnings.includes('rows') && <p className="sheet-note">{t('tools.csvRowsWarning')}</p>}
                {out.warnings.includes('columns') && <p className="sheet-note">{t('tools.csvColsWarning')}</p>}
                <div className="tools-wizard-preview">
                  <div dangerouslySetInnerHTML={{ __html: out.html }} />
                </div>
                <div className="tools-row">
                  <button type="button" className="dialog-btn" onClick={() => setCsvWizard(null)}>{t('tools.csvCancel')}</button>
                  <button type="button" className="dialog-btn primary" onClick={insertFromWizard}>{t('tools.csvInsert')}</button>
                </div>
              </div>
            );
          })()}

          <div className="sheet-section">{t('tools.findReplace')}</div>
          <div className="tools-row">
            <input className="dialog-input" value={findText} placeholder={t('tools.find')} onChange={(e) => { setFindText(e.target.value); setMatchCount(countMatches(e.target.value)); }} />
            <input className="dialog-input" value={replaceText} placeholder={t('tools.replace')} onChange={(e) => setReplaceText(e.target.value)} />
            <button type="button" className="dialog-btn" disabled={!findText} onClick={replaceAll}>{t('tools.replaceAll')}</button>
          </div>
          {findText && <p className="sheet-note">{t('tools.matches', { count: matchCount })}</p>}

          <div className="sheet-section">{t('tools.snapshots')}</div>
          <div className="tools-row">
            <button type="button" className="dialog-btn" onClick={() => takeSnapshot()}>{t('tools.snapshotNow')}</button>
          </div>
          {snapshots.length === 0 && <p className="sheet-note">{t('tools.snapshotEmpty')}</p>}
          {snapshots.map((snap) => (
            <div key={snap.id} className="tools-row">
              <span className="tools-snippet">{new Date(snap.at).toLocaleString()}</span>
              <button type="button" className="dialog-btn" onClick={() => { takeSnapshot(); if (editor) editor.commands.setContent(snap.html, true); onToast(t('tools.restore'), 'success'); }}>{t('tools.restore')}</button>
              <button type="button" className="dialog-btn danger" onClick={() => { removeSnapshot(createSnapshotStore(), snap.id); refreshSnapshots(); }}>{t('tools.delete')}</button>
            </div>
          ))}

          <div className="sheet-section">{t('tools.linkCard')}</div>
          <div className="tools-row">
            <input className="dialog-input" value={linkUrl} placeholder={t('tools.linkCardUrl')} onChange={(e) => setLinkUrl(e.target.value)} />
            <button type="button" className="dialog-btn" disabled={!linkUrl.trim()} onClick={fetchLinkCard}>{t('tools.linkCardFetch')}</button>
          </div>
          {linkCard && (
            <div className="tools-row">
              <span className="tools-snippet">{linkCard.title}</span>
              <button type="button" className="dialog-btn primary" onClick={insertLinkCard}>{t('tools.linkCardInsert')}</button>
            </div>
          )}

          <div className="sheet-section">{t('tools.goal')}</div>
          <div className="tools-row">
            <input className="dialog-input" type="number" min="0" value={goalWords || ''} placeholder="500" onChange={(e) => { const v = Number(e.target.value) || 0; setGoalWords(v); try { localStorage.setItem('tfr-goal-words', JSON.stringify(v)); } catch {} }} />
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

          <div className="sheet-section">{t('tools.presets')}</div>
          <div className="tools-row">
            <input className="dialog-input" value={presetDraftName} placeholder={t('tools.presetName')} onChange={(e) => setPresetDraftName(e.target.value)} />
            <button type="button" className="dialog-btn" disabled={!presetDraftName.trim()} onClick={saveCurrentPreset}>{t('tools.presetSave')}</button>
          </div>
          {presets.length === 0 && <p className="sheet-note">{t('tools.presetEmpty')}</p>}
          {presets.map((preset) => (
            <div key={preset.name} className="tools-row">
              <span className="tools-snippet">{preset.name}{preset.chatId ? `: ${preset.chatId}` : ''}</span>
              <button type="button" className="dialog-btn" onClick={() => onApplyPreset && onApplyPreset(preset)}>{t('tools.presetApply')}</button>
              <button type="button" className="dialog-btn danger" onClick={() => { deletePreset(createPresetStore(), preset.name); refreshPresets(); }}>{t('tools.delete')}</button>
            </div>
          ))}

          <div className="sheet-section">{t('tools.placeholders')}</div>
          {extractPlaceholders(editor ? editor.getText() : '').length === 0 && <p className="sheet-note">{t('tools.placeholdersNone')}</p>}
          {extractPlaceholders(editor ? editor.getText() : '').map((name) => (
            <div key={name} className="tools-row">
              <span className="tools-snippet">{`{{${name}}}`}</span>
              <input className="dialog-input" value={placeholderValues[name] || ''} placeholder={name} onChange={(e) => setPlaceholderValues({ ...placeholderValues, [name]: e.target.value })} />
            </div>
          ))}
          {extractPlaceholders(editor ? editor.getText() : '').length > 0 && (
            <button type="button" className="dialog-btn primary" onClick={applyPlaceholdersToEditor}>{t('tools.placeholdersApply')}</button>
          )}

          <div className="sheet-section">{t('tools.notes')}</div>
          <div className="tools-row">
            <input className="dialog-input" value={noteDraft} placeholder={t('tools.notePlaceholder')} onChange={(e) => setNoteDraft(e.target.value)} />
            <button type="button" className="dialog-btn" disabled={!noteDraft.trim()} onClick={addMarginNote}>{t('tools.noteAdd')}</button>
          </div>
          {notes.length === 0 && <p className="sheet-note">{t('tools.noteEmpty')}</p>}
          {findNotesForHtml(createNoteStore(), html || '').map((note, i) => (
            <div key={`${note.createdAt}-${i}`} className="tools-row">
              <span className="tools-snippet">{note.excerpt} — {note.note}</span>
              <button type="button" className="dialog-btn danger" onClick={() => { removeNote(createNoteStore(), [...listNotes(createNoteStore())].findIndex((n) => n.createdAt === note.createdAt && n.excerpt === note.excerpt)); refreshNotes(); }}>{t('tools.delete')}</button>
            </div>
          ))}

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
          <div className="tools-row">
            <input className="dialog-input" value={libraryQuery} placeholder={t('tools.librarySearch')} onChange={(e) => setLibraryQuery(e.target.value)} />
            <select value={libraryFolder} onChange={(e) => setLibraryFolder(e.target.value)}>
              <option value="">{t('tools.libraryUnfiled')}</option>
              {listFolders(createLibraryMetaStore(), libraryItems || []).map((folder) => (
                <option key={folder} value={folder}>{folder}</option>
              ))}
            </select>
          </div>
          {filterLibraryItems(createLibraryMetaStore(), libraryItems || [], { query: libraryQuery, folder: libraryFolder }).map((item) => {
            const meta = getLibraryMeta(createLibraryMetaStore(), item);
            return (
              <div key={item.id} className="tools-row">
                <span className="tools-snippet">{item.kind}: {item.name}{meta.folder ? ` · ${meta.folder}` : ''}{meta.tags.length ? ` · ${meta.tags.join(', ')}` : ''}</span>
                <input
                  className="dialog-input"
                  style={{ maxWidth: 120 }}
                  placeholder={t('tools.libraryFolder')}
                  defaultValue={meta.folder}
                  onBlur={(e) => setLibraryMeta(createLibraryMetaStore(), item, { folder: e.target.value })}
                />
                <button type="button" className="dialog-btn" onClick={() => onLoadLibrary(item)}>{t('library.load')}</button>
                <button type="button" className="dialog-btn danger" onClick={() => onDeleteLibraryItem && onDeleteLibraryItem(item)}>{t('tools.delete')}</button>
              </div>
            );
          })}
          <div className="sheet-section">{t('history.title')}</div>
          {(historyItems || []).length === 0 && <p className="sheet-note">{t('history.empty')}</p>}
          {(historyItems || []).map((item) => (
            <div key={item.id} className="tools-row">
              <span className="tools-snippet">{String(item.html || '').replace(/<[^>]*>/g, '').slice(0, 100)}</span>
              <button type="button" className="dialog-btn" onClick={() => onHistoryReload(item)}>{t('history.reload')}</button>
            </div>
          ))}

          <div className="sheet-section">{t('tools.scheduled')}</div>
          {!schedulingAvailable && <p className="sheet-note">{t('tools.scheduledUnavailable')}</p>}
          {schedulingAvailable && (
            <>
              <div className="tools-row">
                <input type="datetime-local" className="dialog-input" value={scheduleWhen} onChange={(e) => setScheduleWhen(e.target.value)} aria-label={t('tools.scheduledWhen')} />
                <button
                  type="button"
                  className="dialog-btn"
                  disabled={!scheduleWhen}
                  onClick={() => {
                    const ms = Date.parse(scheduleWhen);
                    if (Number.isFinite(ms) && onSchedule) onSchedule(Math.floor(ms / 1000));
                  }}
                >
                  {t('tools.scheduledNow')}
                </button>
                <button type="button" className="dialog-btn" onClick={onScheduledRefresh}>{t('library.refresh')}</button>
              </div>
              {(scheduledItems || []).length === 0 && <p className="sheet-note">{t('tools.scheduledEmpty')}</p>}
              {(scheduledItems || []).map((item) => (
                <div key={item.id} className="tools-row">
                  <span className="tools-snippet">
                    {item.status} · {new Date((item.run_at || 0) * 1000).toLocaleString()}{item.last_error ? ` · ${item.last_error}` : ''}
                  </span>
                  {item.status === 'queued' && (
                    <button type="button" className="dialog-btn danger" onClick={() => onCancelScheduled && onCancelScheduled(item)}>{t('tools.delete')}</button>
                  )}
                </div>
              ))}
            </>
          )}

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
