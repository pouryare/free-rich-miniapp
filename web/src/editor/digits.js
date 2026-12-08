/**
 * Localized digit handling for tables and prose.
 * Persian (۰-۹) and Arabic-Indic (٠-٩) digits become ASCII so numeric
 * parsing, sorting, and totals behave identically across scripts.
 */

const FA = '۰۱۲۳۴۵۶۷۸۹';
const AR = '٠١٢٣٤٥٦٧٨٩';

/** Convert Persian/Arabic-Indic digits to ASCII 0-9, leaving everything else. */
export function normalizeDigits(text) {
  return String(text || '')
    .replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR.indexOf(d)));
}

/**
 * Parse a table cell as a number after digit normalization.
 * Accepts thousand separators (`,` and `٬`), a leading minus, and decimals.
 * Returns null for empty or non-numeric cells (e.g. "12.5%" stays text).
 */
export function parseNumericCell(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const normalized = normalizeDigits(raw).replace(/٬/g, ',').replace(/\s/g, '');
  if (!/^-?\d{1,3}(,\d{3})*(\.\d+)?$/.test(normalized) && !/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  const num = Number(normalized.replace(/,/g, ''));
  return Number.isFinite(num) ? num : null;
}
