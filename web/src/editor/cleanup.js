/**
 * Text cleanup — the "smart cleanup" brush.
 * Pure string transforms so the editor glue can run them in one transaction
 * (one undo reverts the whole cleanup).
 */

/**
 * Normalize Arabic-script variants to Persian where they differ, and drop
 * invisible direction/format controls that sneak in from chat apps.
 * @param {string} text
 */
export function normalizeFa(text) {
  return String(text || '')
    .replace(/[يى]/g, 'ی') // Arabic yeh / alef maksura -> Farsi yeh
    .replace(/ك/g, 'ک') // Arabic kaf -> keheh
    .replace(/ۀ/g, 'ه') // superscript alef forms are dropped to plain heh by fan-out below
    .replace(/[ً-ٟ]/g, '') // Arabic harakat (diacritics)
    .replace(/[‎‏؜]/g, ''); // LRM/RLM/ALM
}

/**
 * Conservative whitespace cleanup: collapse runs of spaces, remove space
 * before common punctuation, trim trailing spaces per line. Newlines and
 * code-block semantics are the caller's concern (selection-only use).
 * @param {string} text
 * @returns {string}
 */
export function cleanText(text) {
  return String(text || '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([,.;:!?،؛؟])/g, '$1')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
