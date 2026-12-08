/**
 * Outline extraction — headings of the current document, computed fresh on
 * every call so the navigator always prints the latest structure (auto-refresh
 * by construction, no cache to invalidate).
 *
 * @param {string} html editor HTML
 * @returns {Array<{level: number, text: string, index: number}>}
 */
export function extractOutline(html) {
  if (!html || typeof html !== 'string') return [];
  const out = [];
  const re = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi;
  let match;
  let index = 0;
  while ((match = re.exec(html)) !== null) {
    const text = match[2].replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
    out.push({ level: Number(match[1]), text, index: index++ });
  }
  return out;
}
