/**
 * Link-card fetcher with SSRF guards.
 *
 * Threat model: an authenticated Mini App user asks the server to fetch an
 * arbitrary URL. Without guards that is a server-side request forgery hole
 * (internal services, cloud metadata). Defenses, all mandatory:
 *   - http/https only, no credentials in URL
 *   - hostnames resolving into private/loopback/link-local ranges refused
 *     (literal IPs checked directly; DNS names are NOT resolved here because
 *     Worker fetch cannot pin resolutions — instead `localhost` and `.local`
 *     style names are refused, and redirects are re-validated per hop)
 *   - ≤3 redirects, each re-validated
 *   - 5s timeout, ≤256KB body, text/html or text/plain only
 *   - response reduced to title/description/image (OpenGraph), never raw HTML
 */

const PRIVATE_RANGES = [
  /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./,
  /^127\./, /^169\.254\./, /^0\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
];

export function isSafeCardUrl(raw) {
  let url;
  try { url = new URL(String(raw || '')); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return null;
  if (host === '::1' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) && PRIVATE_RANGES.some((re) => re.test(host))) return null;
  return url;
}

function metaContent(html, property) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${property}["'][^>]*content=["']([^"']*)["']`, 'i');
  const m = html.match(re);
  return m ? m[1].replace(/&amp;/g, '&').trim() : '';
}

/**
 * @param {string} rawUrl
 * @param {Function} fetchImpl injected for tests
 * @returns {Promise<{ok: boolean, description?: string, card?: object}>}
 */
export async function fetchLinkCard(rawUrl, fetchImpl = fetch) {
  let url = isSafeCardUrl(rawUrl);
  if (!url) return { ok: false, description: 'That address is not allowed.' };

  for (let hop = 0; hop <= 3; hop += 1) {
    let res;
    try {
      res = await fetchImpl(url.toString(), {
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
        headers: { 'User-Agent': 'FreeRichMiniApp link-card/1.0' },
      });
    } catch {
      return { ok: false, description: 'Could not fetch that page.' };
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location || hop === 3) return { ok: false, description: 'Too many redirects.' };
      url = isSafeCardUrl(new URL(location, url).toString());
      if (!url) return { ok: false, description: 'Redirect target is not allowed.' };
      continue;
    }
    if (!res.ok) return { ok: false, description: 'That page could not be loaded.' };
    const type = res.headers.get('content-type') || '';
    if (!/text\/(html|plain)/.test(type)) return { ok: false, description: 'That is not a web page.' };
    const text = (await res.text()).slice(0, 256 * 1024);
    const title = metaContent(text, 'og:title') || (text.match(/<title>([^<]*)<\/title>/i) || [])[1]?.trim().replace(/&amp;/g, '&') || url.hostname;
    return {
      ok: true,
      card: {
        url: url.toString(),
        title: title.slice(0, 200),
        description: metaContent(text, 'og:description').slice(0, 500),
        image: isSafeCardUrl(metaContent(text, 'og:image'))?.toString() || '',
      },
    };
  }
  return { ok: false, description: 'Too many redirects.' };
}
