import { normalizeDigits } from './digits.js';

/**
 * CSV -> table HTML for import. One header row + body rows, plain-text cells
 * (Telegram table cells carry no media or inline styles). Quotes and embedded
 * commas are handled; ragged rows are padded so the table stays rectangular.
 */

function esc(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Pick the delimiter by counting candidates on the first non-empty line
// outside quotes. Excel in decimal-comma locales writes `;`-separated CSV.
export function sniffDelimiter(input) {
  const firstLine = input.split('\n').find((l) => l.trim() !== '') || '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;
  for (let i = 0; i < firstLine.length; i += 1) {
    const ch = firstLine[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && counts[ch] !== undefined) counts[ch] += 1;
  }
  let best = ',';
  for (const d of [';', '\t']) if (counts[d] > counts[best]) best = d;
  return best;
}

export function parseCsvWithDelimiter(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const cleaned = String(text || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const delim = delimiter || sniffDelimiter(cleaned);
  const input = cleaned;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') { field += '"'; i += 1; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field); field = '';
    } else if (ch === '\n') {
      row.push(field); field = '';
      rows.push(row); row = [];
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.length > 1 || (r[0] || '').trim() !== '');
}

export function parseCsv(text) {
  return parseCsvWithDelimiter(text);
}

/**
 * @param {string} text CSV content
 * @returns {string} table HTML or '' for empty input
 */
function rowsToTableHtml(rows) {
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  if (width === 0) return '';
  // tableHeader/tableCell require block content, so every cell carries a <p>;
  // a bare <th></th> throws "Invalid content for node tableHeader" on insert.
  const cell = (value, tag) => `<${tag}><p>${esc(value || '')}</p></${tag}>`;
  const body = rows.map((r, ri) => {
    const tag = ri === 0 ? 'th' : 'td';
    const cells = Array.from({ length: width }, (_, ci) => cell(r[ci] || '', tag)).join('');
    return `<tr>${cells}</tr>`;
  }).join('');
  return `<table><tbody>${body}</tbody></table>`;
}

export function csvToTableHtml(text) {
  let rows = parseCsv(text);
  // Spreadsheet exports often open with blank/title rows; the first row with
  // any content becomes the header row.
  while (rows.length > 1 && rows[0].every((c) => String(c || '').trim() === '')) rows.shift();
  return rowsToTableHtml(rows);
}

/** First row with at least two non-empty cells; falls back to row 0. */
export function detectHeaderRow(rows) {
  const idx = (rows || []).findIndex((r) => (r || []).filter((c) => String(c || '').trim() !== '').length >= 2);
  return idx === -1 ? 0 : idx;
}

function rowText(row) {
  return (row || []).map((c) => String(c || '').trim()).filter(Boolean).join(' ');
}

/**
 * Wizard transform: title rows become paragraphs above the table, fully
 * blank rows are dropped, and the chosen header row becomes <th> cells.
 * @returns {{ html: string, warnings: string[], headerRow: number, delimiter: string }}
 */
export function csvToWizardHtml(text, options = {}) {
  const delimiter = options.delimiter || sniffDelimiter(String(text || ''));
  let rows = parseCsvWithDelimiter(text, delimiter);
  const warnings = [];
  if (!rows.length) return { html: '', warnings: ['empty'], headerRow: 0, delimiter };

  const headerRow = Number.isInteger(options.headerRow) ? Math.max(0, Math.min(options.headerRow, rows.length - 1)) : detectHeaderRow(rows);
  const width = Math.max(...rows.map((r) => r.length));
  if (width > 20) warnings.push('columns');
  if (rows.length > 200) warnings.push('rows');

  const titleParagraphs = [];
  for (let i = 0; i < headerRow; i += 1) {
    const t = rowText(rows[i]);
    if (t) titleParagraphs.push(`<p>${esc(t)}</p>`);
  }

  let tableRows = rows.slice(headerRow).filter((r) => (r || []).some((c) => String(c || '').trim() !== ''));
  if (options.dropEmptyColumns) {
    const keep = [];
    for (let c = 0; c < width; c += 1) {
      if (tableRows.some((r) => String((r || [])[c] || '').trim() !== '')) keep.push(c);
    }
    tableRows = tableRows.map((r) => keep.map((c) => (r || [])[c] || ''));
  }
  if (options.normalizeDigits) {
    tableRows = tableRows.map((r) => (r || []).map((c) => normalizeDigits(c)));
  }

  return {
    html: `${titleParagraphs.join('')}${rowsToTableHtml(tableRows)}`,
    warnings,
    headerRow,
    delimiter,
  };
}
