/**
 * Formula symbol pad — tappable LaTeX fragments for the formula prompt.
 * Each entry inserts at the caret position of the formula input.
 */
export const FORMULA_SNIPPETS = [
  { label: 'x²', insert: '^{2}' },
  { label: 'xⁿ', insert: '^{n}' },
  { label: '√', insert: '\\sqrt{}' },
  { label: 'a/b', insert: '\\frac{}{}' },
  { label: '∞', insert: '\\infty' },
  { label: 'π', insert: '\\pi' },
  { label: 'α', insert: '\\alpha' },
  { label: 'β', insert: '\\beta' },
  { label: 'θ', insert: '\\theta' },
  { label: 'λ', insert: '\\lambda' },
  { label: 'Σ', insert: '\\sum_{}^{}' },
  { label: '∫', insert: '\\int_{}^{}' },
  { label: '≤', insert: '\\le' },
  { label: '≥', insert: '\\ge' },
  { label: '≠', insert: '\\ne' },
  { label: '±', insert: '\\pm' },
  { label: '·', insert: '\\cdot' },
  { label: '→', insert: '\\to' },
];

/**
 * Insert a snippet at a caret offset and return the new value + caret.
 * Empty {} pairs are skipped so the caret lands inside them.
 */
export function insertSnippetAt(value, caret, insert) {
  const next = value.slice(0, caret) + insert + value.slice(caret);
  const emptyPair = insert.indexOf('{}');
  const nextCaret = emptyPair >= 0 ? caret + emptyPair + 1 : caret + insert.length;
  return { value: next, caret: nextCaret };
}
