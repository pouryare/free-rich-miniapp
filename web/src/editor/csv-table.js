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
function sniffDelimiter(input) {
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

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const cleaned = String(text || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const delimiter = sniffDelimiter(cleaned);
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
    } else if (ch === delimiter) {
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

/**
 * @param {string} text CSV content
 * @returns {string} table HTML or '' for empty input
 */
export function csvToTableHtml(text) {
  let rows = parseCsv(text);
  // Spreadsheet exports often open with blank/title rows; the first row with
  // any content becomes the header row.
  while (rows.length > 1 && rows[0].every((c) => String(c || '').trim() === '')) rows.shift();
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
