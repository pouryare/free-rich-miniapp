/**
 * CsvWizard — first-class CSV import sheet (wave 5), extracted from ToolsSheet.
 *
 * Owns the file picker, wizard state, live preview, and insert. Options
 * (delimiter when explicitly chosen, drop-empty-columns, digit normalization)
 * persist on-device under `tfr-csv-wizard-prefs`; the header row is always
 * auto-detected per file. Cancel leaves the sheet with no state kept.
 *
 * @module components/CsvWizard
 */
import { useEffect, useRef, useState } from 'react';
import { CloseIcon } from './Icons.jsx';
import { useI18n } from '../i18n/index.js';
import { csvToWizardHtml, detectHeaderRow, parseCsvWithDelimiter } from '../editor/csv-table.js';
import { withinOpenGuard } from '../lib/dismiss.js';

export const CSV_PREFS_KEY = 'tfr-csv-wizard-prefs';

function loadPrefs() {
  try {
    const raw = localStorage.getItem(CSV_PREFS_KEY);
    const p = raw ? JSON.parse(raw) : {};
    return {
      delimiter: typeof p.delimiter === 'string' ? p.delimiter : '',
      dropEmptyColumns: !!p.dropEmptyColumns,
      normalizeDigits: p.normalizeDigits !== false,
    };
  } catch {
    return { delimiter: '', dropEmptyColumns: false, normalizeDigits: true };
  }
}

function savePrefs(prefs) {
  try { localStorage.setItem(CSV_PREFS_KEY, JSON.stringify(prefs)); } catch { /* best-effort */ }
}

/**
 * @param {{
 *   open: boolean,
 *   editor: object|null,
 *   onClose: () => void,
 *   onToast: (msg: string, type?: string) => void,
 * }} props
 */
export default function CsvWizard({ open, editor, onClose, onToast }) {
  const { t } = useI18n();
  const fileRef = useRef(null);
  const openedAtRef = useRef(0);
  const [wizard, setWizard] = useState(null);

  useEffect(() => { if (open) openedAtRef.current = Date.now(); }, [open]);
  useEffect(() => { if (!open) setWizard(null); }, [open]);

  if (!open) return null;

  const onBackdropPointerDown = (event) => {
    if (event.target !== event.currentTarget) return;
    if (withinOpenGuard(openedAtRef.current, Date.now())) return;
    onClose();
  };

  const update = (patch) => {
    setWizard((w) => {
      if (!w) return w;
      const next = { ...w, ...patch };
      savePrefs({
        delimiter: next.delimiter || '',
        dropEmptyColumns: !!next.dropEmptyColumns,
        normalizeDigits: next.normalizeDigits !== false,
      });
      return next;
    });
  };

  const onFile = async (file) => {
    if (!file) return;
    try {
      const text = await file.text();
      if (!editor) { onToast(t('tools.csvEmpty'), 'error'); return; }
      const rows = parseCsvWithDelimiter(text);
      if (!rows.length) { onToast(t('tools.csvEmpty'), 'error'); return; }
      const prefs = loadPrefs();
      setWizard({
        text,
        delimiter: prefs.delimiter,
        headerRow: detectHeaderRow(rows),
        dropEmptyColumns: prefs.dropEmptyColumns,
        normalizeDigits: prefs.normalizeDigits,
      });
    } catch {
      onToast(t('tools.csvEmpty'), 'error');
    }
  };

  const out = wizard ? csvToWizardHtml(wizard.text, {
    delimiter: wizard.delimiter || undefined,
    headerRow: wizard.headerRow,
    dropEmptyColumns: wizard.dropEmptyColumns,
    normalizeDigits: wizard.normalizeDigits,
  }) : null;
  const rows = wizard ? parseCsvWithDelimiter(wizard.text, wizard.delimiter || undefined) : [];

  const insert = () => {
    if (!wizard || !editor || !out) return;
    if (!out.html) { onToast(t('tools.csvEmpty'), 'error'); return; }
    editor.chain().focus().insertContent(out.html).run();
    onToast(t('tools.csvImported'), 'success');
    onClose();
  };

  return (
    <div className="overlay" onPointerDown={onBackdropPointerDown}>
      <div className="sheet">
        <div className="sheet-head">
          <h3>{t('tools.csvWizard')}</h3>
          <button type="button" className="sheet-close" onClick={onClose} aria-label={t('window.close')}>
            <CloseIcon />
          </button>
        </div>
        <div className="sheet-body">
          <div className="tools-row">
            <button type="button" className="dialog-btn" onClick={() => fileRef.current && fileRef.current.click()}>
              {t('tools.importCsv')}
            </button>
            <input
              ref={fileRef}
              type="file"
              hidden
              accept=".csv,text/csv"
              onChange={(event) => { onFile(event.target.files && event.target.files[0]); event.target.value = ''; }}
            />
          </div>

          {wizard && out && (
            <>
              <div className="tools-row">
                <label>{t('tools.csvDelimiter')}</label>
                <select value={wizard.delimiter} onChange={(e) => update({ delimiter: e.target.value })}>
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
                  value={wizard.headerRow}
                  onChange={(e) => update({ headerRow: Number(e.target.value) || 0 })}
                />
              </div>
              <label className="tools-check">
                <input type="checkbox" checked={wizard.dropEmptyColumns} onChange={(e) => update({ dropEmptyColumns: e.target.checked })} />
                {t('tools.csvDropEmpty')}
              </label>
              <label className="tools-check">
                <input type="checkbox" checked={wizard.normalizeDigits} onChange={(e) => update({ normalizeDigits: e.target.checked })} />
                {t('tools.csvNormalizeDigits')}
              </label>
              {out.warnings.includes('rows') && <p className="sheet-note">{t('tools.csvRowsWarning')}</p>}
              {out.warnings.includes('columns') && <p className="sheet-note">{t('tools.csvColsWarning')}</p>}
              <div className="tools-wizard-preview">
                <div dangerouslySetInnerHTML={{ __html: out.html }} />
              </div>
              <div className="tools-row tools-wizard-actions">
                <button type="button" className="dialog-btn" onClick={onClose}>{t('tools.csvCancel')}</button>
                <button type="button" className="dialog-btn primary" onClick={insert}>{t('tools.csvInsert')}</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
