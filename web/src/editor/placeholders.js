/**
 * `{{name}}` tokens filled in before send. Values are always inserted as
 * plain text — never parsed as HTML (blueprint invariant 3).
 */

const TOKEN = /\{\{\s*([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*\}\}/g;

/** Unique placeholder names in first-appearance order. */
export function extractPlaceholders(text) {
  const out = [];
  const seen = new Set();
  for (const m of String(text || '').matchAll(TOKEN)) {
    if (!seen.has(m[1])) {
      seen.add(m[1]);
      out.push(m[1]);
    }
  }
  return out;
}

/**
 * Replace tokens that have a supplied value; report what remains unresolved.
 * @param {string} text
 * @param {Record<string,string>} values
 */
export function applyPlaceholdersText(text, values = {}) {
  let result = String(text || '');
  for (const name of extractPlaceholders(result)) {
    if (values[name] !== undefined && values[name] !== null) {
      result = result.split(`{{${name}}}`).join(String(values[name]));
      result = result.split(`{{ ${name} }}`).join(String(values[name]));
    }
  }
  return { text: result, unresolved: extractPlaceholders(result) };
}
