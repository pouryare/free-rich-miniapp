// Verify Telegram Mini App initData (HMAC-SHA256, Web Crypto).
// Algorithm: https://core.telegram.org/bots/webapps#initializing-mini-apps
//   secret_key = HMAC-SHA256(key="WebAppData", message=bot_token)
//   data_check_string = all fields except `hash`, sorted by key, joined with "\n"
//   expected = hex(HMAC-SHA256(key=secret_key, message=data_check_string))

const enc = new TextEncoder();

async function hmacRaw(keyRaw, message) {
  const key = await crypto.subtle.importKey('raw', keyRaw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return new Uint8Array(sig);
}

const toHex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

/**
 * @param {string} initData raw initData query string
 * @param {string} botToken
 * @param {{ maxAgeSeconds?: number, nowSeconds?: number }} [opts]
 * @returns {Promise<{ ok: true, user: object, authDate: number, queryId?: string } | { ok: false, reason: string }>}
 */
export async function verifyInitData(initData, botToken, opts = {}) {
  if (!botToken) return { ok: false, reason: 'no_bot_token' };
  if (!initData || typeof initData !== 'string') return { ok: false, reason: 'missing_initdata' };
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return { ok: false, reason: 'no_hash' };

  const pairs = [];
  for (const [key, value] of params.entries()) {
    if (key !== 'hash') pairs.push([key, value]);
  }
  pairs.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');

  const secretKey = await hmacRaw(enc.encode('WebAppData'), botToken);
  const expected = toHex(await hmacRaw(secretKey, dataCheckString));
  // Constant-time-ish compare over equal-length strings.
  if (expected.length !== hash.length) return { ok: false, reason: 'bad_hash' };
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ hash.charCodeAt(i);
  if (diff !== 0) return { ok: false, reason: 'bad_hash' };

  const authDate = Number(params.get('auth_date') || 0);
  const now = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  const maxAge = opts.maxAgeSeconds ?? 24 * 60 * 60;
  if (!authDate || now - authDate > maxAge || authDate > now + 60) return { ok: false, reason: 'expired' };

  let user = null;
  try {
    user = JSON.parse(params.get('user') || 'null');
  } catch {
    return { ok: false, reason: 'bad_user' };
  }
  if (!user || !Number.isSafeInteger(user.id)) return { ok: false, reason: 'bad_user' };

  return { ok: true, user, authDate, queryId: params.get('query_id') || undefined };
}
