import { parseNumericCell } from './digits.js';

/**
 * Sum one table column's cell texts.
 * `coverage` is parsed/present; the UI refuses low-coverage sums instead of
 * silently producing a wrong total.
 */
export function sumColumnValues(values) {
  let total = 0;
  let parsed = 0;
  let present = 0;
  for (const value of values || []) {
    if (String(value ?? '').trim() === '') continue;
    present += 1;
    const num = parseNumericCell(value);
    if (num !== null) {
      total += num;
      parsed += 1;
    }
  }
  return {
    total,
    parsed,
    present,
    coverage: present ? parsed / present : 0,
  };
}

/** Format a total without locale group separators beyond plain commas. */
export function formatTableNumber(value) {
  if (!Number.isFinite(value)) return '';
  const rounded = Math.abs(value - Math.round(value)) < 1e-9 ? Math.round(value) : value;
  const [int, frac] = String(rounded).split('.');
  const sign = int.startsWith('-') ? '-' : '';
  const digits = sign ? int.slice(1) : int;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${grouped}${frac ? `.${frac}` : ''}`;
}
