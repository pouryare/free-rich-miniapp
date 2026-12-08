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

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const input = String(text || '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') { field += '"'; i += 1; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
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
  const rows = parseCsv(text);
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  if (width === 0) return '';
  const cell = (value, tag) => `<${tag}>${esc(value || '')}</${tag}>`;
  const body = rows.map((r, ri) => {
    const tag = ri === 0 ? 'th' : 'td';
    const cells = Array.from({ length: width }, (_, ci) => cell(r[ci] || '', tag)).join('');
    return `<tr>${cells}</tr>`;
  }).join('');
  return `<table><tbody>${body}</tbody></table>`;
}
