import { parseNumericCell } from './digits.js';

/**
 * Sort data rows (arrays of cell strings) by one column.
 * Numeric cells compare numerically; text compares by locale rules; blanks
 * always sort last, in both directions.
 */
export function sortRowsByColumn(rows, columnIndex, direction = 'asc') {
  const sign = direction === 'desc' ? -1 : 1;
  const col = Number.isInteger(columnIndex) ? columnIndex : 0;
  return [...(rows || [])].sort((a, b) => {
    const av = String((a || [])[col] ?? '');
    const bv = String((b || [])[col] ?? '');
    const aBlank = av.trim() === '';
    const bBlank = bv.trim() === '';
    if (aBlank && bBlank) return 0;
    if (aBlank) return 1;
    if (bBlank) return -1;
    const an = parseNumericCell(av);
    const bn = parseNumericCell(bv);
    const cmp = an !== null && bn !== null
      ? an - bn
      : av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
    return cmp * sign;
  });
}

/** Remove later rows whose trimmed cells exactly repeat an earlier row. */
export function dedupeRows(rows) {
  const seen = new Set();
  const kept = [];
  let removed = 0;
  for (const row of rows || []) {
    const key = JSON.stringify((row || []).map((c) => String(c ?? '').trim()));
    if (seen.has(key)) {
      removed += 1;
      continue;
    }
    seen.add(key);
    kept.push(row);
  }
  return { rows: kept, removed };
}
