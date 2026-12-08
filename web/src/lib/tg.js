/**
 * Telegram Mini App bridge — replaces the Electron preload (`window.app`).
 * Every Bot API call goes through a serverless endpoint; the bot token never
 * reaches the client. Transport: Telegram.Serverless on tgcloud, plain
 * fetch('/api/<name>') with initData elsewhere (Cloudflare Worker). Outside Telegram (plain browser) a small mock keeps the
 * editor usable for local development: drafts persist in localStorage and
 * sending is refused with a clear message.
 */

const wa = () => (typeof window !== 'undefined' && window.Telegram && window.Telegram.WebApp) || null;

export const inTelegram = () => !!(wa() && wa().initData);

export function freshInitData() {
  const w = wa();
  return (w && typeof w.initData === 'string' && w.initData) || '';
}

export function initTelegram() {
  const w = wa();
  if (!w) return;
  w.ready();
  w.expand();
  try {
    if (w.disableVerticalSwipes) w.disableVerticalSwipes();
  } catch {
    /* older clients */
  }
}

export const colorScheme = () => (wa() && wa().colorScheme) || null;
export const userLanguage = () => (wa() && wa().initDataUnsafe?.user?.language_code) || (navigator.language || '').slice(0, 2);

export function setClosingConfirmation(on) {
  const w = wa();
  if (!w) return;
  try {
    if (on) w.enableClosingConfirmation();
    else w.disableClosingConfirmation();
  } catch {
    /* ignore */
  }
}

export function onThemeChanged(handler) {
  const w = wa();
  if (!w || !w.onEvent) return () => {};
  w.onEvent('themeChanged', handler);
  return () => w.offEvent('themeChanged', handler);
}

/** True on tgcloud hosts, where scheduling has no execution surface. */
export function isTgcloudHost() {
  const host = (typeof window !== 'undefined' && window.location && window.location.hostname) || '';
  return host.endsWith('.tgcloud.ai');
}

const MOCK_KEY = 'tfr-mock-draft';

function mockCall(name, input) {
  if (name === 'saveDraft') {
    localStorage.setItem(MOCK_KEY, JSON.stringify({ html: input.html || '', prefs: input.prefs || null }));
    return { ok: true, updatedAt: Math.floor(Date.now() / 1000) };
  }
  if (name === 'loadDraft') {
    try {
      return { ok: true, ...JSON.parse(localStorage.getItem(MOCK_KEY) || '{"html":"","prefs":null}') };
    } catch {
      return { ok: true, html: '', prefs: null };
    }
  }
  if (name === 'listInbox' || name === 'listLibrary' || name === 'listHistory' || name === 'listScheduled') {
    return { ok: true, items: [] };
  }
  if (name === 'lookupMedia') {
    return { ok: true, fileId: null };
  }
  if (name === 'scheduleSend' || name === 'cancelScheduled') {
    return { ok: false, description: 'Open inside Telegram to schedule messages.' };
  }
  if (name === 'linkCard') {
    return { ok: false, description: 'Open inside Telegram to fetch link cards.' };
  }
  return { ok: false, description: 'Open this app inside Telegram to send messages.' };
}

/**
 * Call a serverless endpoint.
 * @param {string} name - endpoint file name (e.g. 'sendRich').
 * @param {object} [input]
 * @returns {Promise<{ ok: boolean, description?: string, code?: string } & Record<string, unknown>>}
 */
function callViaFetch(name, input, initData) {
  // initData goes in BOTH the Authorization header and the JSON body.
  // Some proxies/age-networks strip Authorization on POST; the body field
  // '__initData' is the resilient fallback. Server prefers header when present.
  const headers = { 'Content-Type': 'application/json' };
  if (initData) headers.Authorization = 'tma ' + initData;
  const body = initData ? { ...input, __initData: initData } : input;
  return fetch('/api/' + name, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
    .then(async (r) => {
      const data = await r.json().catch(() => null);
      if (data && typeof data === 'object') return data;
      return { ok: false, description: 'Request failed (' + r.status + ')' };
    })
    .catch((e) => ({ ok: false, description: (e && e.message) || 'Request failed' }));
}

export function callEndpoint(name, input = {}) {
  return new Promise((resolve) => {
    const w = wa();
    if (!inTelegram()) {
      resolve(mockCall(name, input));
      return;
    }
    // Transport by host: tgcloud serves from *.tgcloud.ai and injects
    // Telegram.Serverless; every other host (Cloudflare workers.dev, custom
    // domains) must use fetch — even if the client injected a Serverless
    // object for the bot, it would route to the wrong platform's backend.
    const host = (typeof window !== 'undefined' && window.location && window.location.hostname) || '';
    const onTgcloud = host.endsWith('.tgcloud.ai');
    if (w.Serverless && (onTgcloud || !host)) {
      try {
        w.Serverless.call(name, input, (err, result) => {
          if (err) {
            resolve({
              ok: false,
              description: err.message || err.type || 'Request failed',
              code: err.parameters && err.parameters.code,
              type: err.type,
            });
          } else {
            resolve(result && typeof result === 'object' ? result : { ok: true, result });
          }
        });
      } catch (e) {
        resolve({ ok: false, description: e.message || 'Request failed' });
      }
      return;
    }
    // Any other deployment (Cloudflare Worker): same contract over HTTP.
    // shortcut: no fallback to Serverless on transient errors; add retry only if flaky in prod.
    callViaFetch(name, input, freshInitData()).then(resolve);
  });
}
