/**
 * Shareable draft links: the draft HTML is base64url-encoded into the URL
 * fragment (#d=...). Fragments are never sent to a server, so the content
 * stays on the device — opening the link just loads a copy locally.
 * Size guard: URLs beyond ~100KB of HTML are refused with a clear error
 * (browsers truncate very long addresses).
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(text) {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export const MAX_SHARE_HTML = 100 * 1024;

/**
 * @param {string} html editor HTML
 * @param {string} [baseUrl] defaults to the current location without fragment
 * @returns {string|null} shareable URL, or null when the draft is too large
 */
export function buildShareUrl(html, baseUrl) {
  if (!html || html.length > MAX_SHARE_HTML) return null;
  const payload = toBase64Url(encoder.encode(html));
  const base = baseUrl || (typeof window !== 'undefined' ? window.location.href.split('#')[0] : '');
  return `${base}#d=${payload}`;
}

/**
 * @param {string} url full URL (or fragment)
 * @returns {string} decoded HTML, or '' when no valid payload is present
 */
export function parseShareUrl(url) {
  const match = String(url || '').match(/#d=([A-Za-z0-9_-]+)/);
  if (!match) return '';
  try {
    return decoder.decode(fromBase64Url(match[1]));
  } catch {
    return '';
  }
}
