/**
 * Telegram Mini App bridge — replaces the Electron preload (`window.app`).
 * Every Bot API call goes through a serverless endpoint; the bot token never
 * reaches the client. Outside Telegram (plain browser) a small mock keeps the
 * editor usable for local development: drafts persist in localStorage and
 * sending is refused with a clear message.
 */

const wa = () => (typeof window !== 'undefined' && window.Telegram && window.Telegram.WebApp) || null;

export const inTelegram = () => !!(wa() && wa().initData);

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
  return { ok: false, description: 'Open this app inside Telegram to send messages.' };
}

/**
 * Call a serverless endpoint.
 * @param {string} name - endpoint file name (e.g. 'sendRich').
 * @param {object} [input]
 * @returns {Promise<{ ok: boolean, description?: string, code?: string } & Record<string, unknown>>}
 */
export function callEndpoint(name, input = {}) {
  return new Promise((resolve) => {
    const w = wa();
    if (!inTelegram() || !w.Serverless) {
      resolve(mockCall(name, input));
      return;
    }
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
  });
}
