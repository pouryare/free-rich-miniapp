// Minimal Telegram Bot API client over fetch (appends the bot token server-side).
import { base64ToBytes } from '../tgcloud/lib/base64.js';

export class BotApiError extends Error {
  constructor(description, code) {
    super(description);
    this.description = description;
    this.code = code;
  }
}

function basisUrl(token) {
  return `https://api.telegram.org/bot${token}/`;
}

/** JSON call. Throws BotApiError with the API description on failure. */
export async function botApi(token, method, payload, fetchImpl = fetch) {
  const res = await fetchImpl(basisUrl(token) + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!data || data.ok !== true) {
    throw new BotApiError((data && data.description) || `Telegram API HTTP ${res.status}`, res.status);
  }
  return data.result;
}

/**
 * Rich-message call. Without uploads this is plain JSON; with uploads the
 * rich_message JSON references attach://<uploadId> parts, sent as multipart.
 * Bot API: sendRichMessage / sendRichMessageDraft / editMessageText accept it.
 */
export async function botApiRich(token, method, payload, fetchImpl = fetch) {
  const uploads = payload.rich_message && payload.rich_message.media;
  const hasFiles = Array.isArray(uploads) && uploads.some((u) => u.media && u.media.media && typeof u.media.media === 'object');
  if (!hasFiles) return botApi(token, method, payload, fetchImpl);

  const form = new FormData();
  for (const [key, value] of Object.entries(payload)) {
    if (key === 'rich_message') continue;
    form.append(key, String(value));
  }
  const rich = { ...payload.rich_message, media: [] };
  for (const item of payload.rich_message.media) {
    const file = item.media && item.media.media;
    if (file && typeof file === 'object' && file.bytes) {
      form.append(item.id, new Blob([file.bytes], { type: file.type || 'application/octet-stream' }), file.name || item.id);
      rich.media.push({ id: item.id, media: { type: item.media.type, media: `attach://${item.id}` } });
    } else {
      rich.media.push(item);
    }
  }
  form.append('rich_message', JSON.stringify(rich));

  const res = await fetchImpl(basisUrl(token) + method, { method: 'POST', body: form });
  const data = await res.json().catch(() => null);
  if (!data || data.ok !== true) {
    throw new BotApiError((data && data.description) || `Telegram API HTTP ${res.status}`, res.status);
  }
  return data.result;
}

/** Build rich_message with upload parts. Mirrors the tgcloud InputFile path. */
export function buildRichMessageCf(html, { isRtl = false, uploads = [] } = {}) {
  const rich = { html };
  if (uploads.length) {
    rich.media = uploads.map((u) => {
      if (u.fileId) {
        return { id: u.id, media: { type: u.kind, media: String(u.fileId) } };
      }
      return {
        id: u.id,
        media: {
          type: u.kind,
          media: { bytes: base64ToBytes(u.data), name: safeName(u.name, u.id), type: String(u.mime || 'application/octet-stream') },
        },
      };
    });
  }
  if (isRtl) rich.is_rtl = true;
  return rich;
}

function safeName(name, fallback) {
  const n = typeof name === 'string' ? name.replace(/[\r\n"\\/]+/g, '_').slice(0, 120) : '';
  return n || fallback;
}
