// Cloudflare Worker entry — same endpoint contract as tgcloud.
// Static assets (dist/) are served by Workers Static Assets; you are only
// called for /api/* and /webhook, plus the SPA fallback configured there.
//
// Env bindings:
//   BOT_TOKEN        secret  bot token (never leaves the server)
//   MINI_APP_URL     var     public URL of this deployment (for /start)
//   WEBHOOK_SECRET   secret  optional telegram secret_token for /webhook
//   DB               D1      drafts table (see migrations/0001_drafts.sql)

import { verifyInitData } from './auth.js';
import { botApi, botApiRich, buildRichMessageCf, BotApiError } from './botapi.js';
import { loadDraftCf, saveDraftCf, deleteDraftCf, recordLastSentCf, getLastSentCf, addInboxCf, listInboxCf, deleteInboxItemCf, clearInboxCf, saveLibraryItemCf, listLibraryCf, deleteLibraryItemCf, recordHistoryCf, listHistoryCf, insertScheduledCf, listScheduledCf, cancelScheduledCf, claimDueScheduledCf, finishScheduledCf, expireStaleScheduledCf, recordMediaFileCf, lookupMediaFileCf } from './store.js';
import { fetchLinkCard } from './linkcard.js';
import { MAX_UPLOAD_TOTAL_BYTES, MAX_HTML_LENGTH, LIMITS } from '../tgcloud/lib/limits.js';
import { validateRichHtml, validateUploads, base64Size } from '../tgcloud/lib/validate.js';
import { base64ToBytes } from '../tgcloud/lib/base64.js';

const DRAFT_ID = 1;
const PREF_KEYS = ['chatId', 'editId', 'businessConnectionId', 'lang', 'rtl'];

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
const fail = (description, status = 400, extra = {}) =>
  json({ ok: false, description, ...extra }, status);

async function resolveTargetCf(token, chatId, userId, fetchImpl) {
  if (chatId === undefined || chatId === null || chatId === '') return userId;
  const raw = typeof chatId === 'string' ? chatId.trim() : chatId;
  if (typeof raw === 'number' ? !Number.isSafeInteger(raw) : !/^(-?\d+|@\w{5,})$/.test(raw)) {
    throw Object.assign(new Error('Invalid chat ID.'), { field: 'chatId' });
  }
  if (String(raw) === String(userId)) return userId;
  let member;
  try {
    member = await botApi(token, 'getChatMember', { chat_id: raw, user_id: userId }, fetchImpl);
  } catch {
    throw Object.assign(new Error('The bot cannot access that chat. Add it first.'), { field: 'chatId' });
  }
  if (!member || (member.status !== 'creator' && member.status !== 'administrator')) {
    throw Object.assign(new Error('Only chat administrators can post there through this bot.'), { field: 'chatId' });
  }
  return typeof raw === 'string' && /^-?\d+$/.test(raw) ? Number(raw) : raw;
}

async function handleSendRich(env, input, userId, fetchImpl) {
  const html = typeof input.html === 'string' ? input.html.trim() : '';
  const mode = input.mode || 'rich';
  if (!['rich', 'draft', 'edit'].includes(mode)) return fail('Unknown send mode.', 400, { field: 'mode' });

  const check = validateRichHtml(html);
  if (!check.ok) return fail(check.message, 400, { field: 'html', code: check.reason });

  let uploads = input.uploads || [];
  // Media reuse: a client may pass fileId (with sha256) instead of bytes.
  // The id is accepted only when it matches a stored (user, hash, kind) row
  // created from a real earlier send (see recordMediaFileCf).
  if (Array.isArray(uploads)) {
    const resolved = [];
    for (const u of uploads) {
      if (u && typeof u === 'object' && u.fileId && u.sha256) {
        const stored = await lookupMediaFileCf(env, userId, String(u.sha256), String(u.kind || ''));
        if (!stored || stored !== String(u.fileId)) {
          return fail('A reused file no longer matches. Send the file again.', 400, { field: 'uploads' });
        }
        resolved.push({ id: u.id, kind: u.kind, fileId: stored });
      } else {
        resolved.push(u);
      }
    }
    uploads = resolved;
  }
  const up = validateUploads(html, uploads, { maxTotal: MAX_UPLOAD_TOTAL_BYTES, allowFileId: true });
  if (!up.ok) return fail(up.message, 400, { field: 'uploads', code: up.reason });
  if (uploads.length && mode !== 'rich') return fail('Local files can only be sent with a normal send.', 400, { field: 'uploads' });

  let chatId;
  try {
    chatId = await resolveTargetCf(env.BOT_TOKEN, input.chatId, userId, fetchImpl);
  } catch (e) {
    return fail(e.message, 400, { field: e.field || 'chatId' });
  }
  const rich_message = buildRichMessageCf(html, { isRtl: !!input.isRtl, uploads });

  try {
    if (mode === 'draft') {
      if (chatId !== userId) return fail('Drafts stream into your private chat only.', 400, { field: 'chatId' });
      await botApiRich(env.BOT_TOKEN, 'sendRichMessageDraft', { chat_id: userId, draft_id: DRAFT_ID, rich_message }, fetchImpl);
      return json({ ok: true, message_id: null });
    }
    if (mode === 'edit') {
      // No explicit ID: caller's own last bot-sent message in this chat.
      let messageId = Number(input.messageId);
      if (!Number.isInteger(messageId) || messageId <= 0) {
        messageId = await getLastSentCf(env, userId, chatId);
        if (!messageId) return fail('No recent message to edit. Send one first, or set a message ID in Settings.', 400, { field: 'messageId' });
      }
      await botApiRich(env.BOT_TOKEN, 'editMessageText', { chat_id: chatId, message_id: messageId, rich_message }, fetchImpl);
      return json({ ok: true, message_id: messageId });
    }
    const result = await botApiRich(env.BOT_TOKEN, 'sendRichMessage', { chat_id: chatId, rich_message }, fetchImpl);
    const sentId = result && result.message_id !== undefined ? result.message_id : null;
    if (sentId) {
      await recordLastSentCf(env, userId, chatId, sentId);
      await recordHistoryCf(env, userId, chatId, sentId, html);
      await captureMediaFileIds(env, userId, uploads, result);
    }
    return json({ ok: true, message_id: sentId });
  } catch (e) {
    if (e instanceof BotApiError) return fail(e.description || 'Telegram rejected the message.', 400, { code: e.code });
    throw e;
  }
}

async function handleSendChecklist(env, input, userId, fetchImpl) {
  const items = Array.isArray(input.items) ? input.items : [];
  if (!items.length || items.length > LIMITS.CHECKLIST_TASKS) {
    return fail(`A checklist needs 1–${LIMITS.CHECKLIST_TASKS} tasks.`, 400, { field: 'items' });
  }
  if (typeof input.businessConnectionId !== 'string' || !/^[A-Za-z0-9_-]{4,128}$/.test(input.businessConnectionId)) {
    return fail('Invalid business connection ID.', 400, { field: 'businessConnectionId' });
  }
  const tasks = items.map((it, i) => {
    const text = String((it && it.text) || '').slice(0, LIMITS.CHECKLIST_TASK_CHARS);
    if (!text) throw Object.assign(new Error('A task is empty.'), { field: 'items' });
    return { id: i + 1, text };
  });
  try {
    const result = await botApi(
      env.BOT_TOKEN,
      'sendChecklist',
      {
        business_connection_id: input.businessConnectionId,
        chat_id: userId,
        checklist: { title: String(input.title || 'Checklist').slice(0, 255), tasks },
      },
      fetchImpl,
    );
    return json({ ok: true, message_id: result && result.message_id !== undefined ? result.message_id : null });
  } catch (e) {
    if (e instanceof BotApiError) return fail(e.description || 'Telegram rejected the checklist.', 400, { code: e.code });
    if (e.field) return fail(e.message, 400, { field: e.field });
    throw e;
  }
}

function sanitizePrefs(input) {
  const prefs = {};
  for (const key of PREF_KEYS) {
    const v = input.prefs && input.prefs[key];
    if (typeof v === 'string' && v.length <= 128) prefs[key] = v;
    else if (typeof v === 'boolean') prefs[key] = v;
  }
  return prefs;
}

/**
 * Undo-send: delete a message ONLY when it is the caller's own recorded last
 * send in that chat. This mirrors the edit-last ownership rule — the record
 * is keyed by authenticated user id, so another user's message can never be
 * resolved (let alone deleted) through this endpoint.
 */
async function handleDeleteMessage(env, input, userId, fetchImpl) {
  const messageId = Number(input.messageId);
  if (!Number.isInteger(messageId) || messageId <= 0) return fail('Invalid message ID.', 400, { field: 'messageId' });
  let chatId;
  try {
    chatId = await resolveTargetCf(env.BOT_TOKEN, input.chatId, userId, fetchImpl);
  } catch (e) {
    return fail(e.message, 400, { field: e.field || 'chatId' });
  }
  const last = await getLastSentCf(env, userId, chatId);
  if (!last || Number(last) !== messageId) {
    return fail('Only a message this bot just sent for you can be undone here.', 400, { field: 'messageId' });
  }
  try {
    await botApi(env.BOT_TOKEN, 'deleteMessage', { chat_id: chatId, message_id: messageId }, fetchImpl);
    return json({ ok: true });
  } catch (e) {
    if (e instanceof BotApiError) return fail(e.description || 'Telegram refused the delete.', 400, { code: e.code });
    throw e;
  }
}

/** Multi-destination send: each chat is admin-checked independently; the
 * result reports per-destination outcomes honestly (partial ≠ pretend-all). */
async function handleSendRichMulti(env, input, userId, fetchImpl) {
  const html = typeof input.html === 'string' ? input.html.trim() : '';
  const check = validateRichHtml(html);
  if (!check.ok) return fail(check.message, 400, { field: 'html', code: check.reason });
  const chatIds = Array.isArray(input.chatIds) ? input.chatIds.slice(0, 5) : [];
  if (!chatIds.length) return fail('No destinations given.', 400, { field: 'chatIds' });
  const rich_message = buildRichMessageCf(html, { isRtl: !!input.isRtl, uploads: [] });
  const results = [];
  for (const raw of chatIds) {
    try {
      const chatId = await resolveTargetCf(env.BOT_TOKEN, raw, userId, fetchImpl);
      const result = await botApiRich(env.BOT_TOKEN, 'sendRichMessage', { chat_id: chatId, rich_message }, fetchImpl);
      const sentId = result && result.message_id !== undefined ? result.message_id : null;
      if (sentId) {
        await recordLastSentCf(env, userId, chatId, sentId);
        await recordHistoryCf(env, userId, chatId, sentId, html);
      }
      results.push({ chatId: String(raw), ok: true, message_id: sentId });
    } catch (e) {
      results.push({ chatId: String(raw), ok: false, description: e.description || e.message || 'Failed.' });
    }
  }
  const allOk = results.every((r) => r.ok);
  return json({ ok: allOk, results }, allOk ? 200 : 400);
}

async function handlePhase3(env, name, input, userId, fetchImpl) {
  switch (name) {
    case 'listInbox':
      return json({ ok: true, items: await listInboxCf(env, userId) });
    case 'deleteInboxItem':
      await deleteInboxItemCf(env, userId, Number(input.id));
      return json({ ok: true });
    case 'clearInbox':
      await clearInboxCf(env, userId);
      return json({ ok: true });
    case 'saveLibraryItem': {
      const kind = String(input.kind || '');
      const itemName = String(input.name || '').slice(0, 80);
      const itemHtml = typeof input.html === 'string' ? input.html : '';
      if (!['template', 'draft'].includes(kind) || !itemName) return fail('Invalid library item.', 400, { field: 'kind' });
      if (itemHtml.length > MAX_HTML_LENGTH * 2) return fail('Item is too large.', 400, { field: 'html' });
      return json(await saveLibraryItemCf(env, userId, kind, itemName, itemHtml));
    }
    case 'listLibrary':
      return json({ ok: true, items: await listLibraryCf(env, userId, input.kind ? String(input.kind) : null) });
    case 'deleteLibraryItem':
      await deleteLibraryItemCf(env, userId, Number(input.id));
      return json({ ok: true });
    case 'listHistory':
      return json({ ok: true, items: await listHistoryCf(env, userId) });
    case 'deleteMessage':
      return handleDeleteMessage(env, input, userId, fetchImpl);
    case 'sendRichMulti':
      return handleSendRichMulti(env, input, userId, fetchImpl);
    case 'linkCard': {
      const card = await fetchLinkCard(input.url, fetchImpl);
      return card.ok ? json({ ok: true, card: card.card }) : fail(card.description, 400);
    }
    default:
      return null;
  }
}

async function handleWave4(env, name, input, userId, fetchImpl) {
  switch (name) {
    case 'scheduleSend': {
      const html = typeof input.html === 'string' ? input.html.trim() : '';
      const check = validateRichHtml(html);
      if (!check.ok) return fail(check.message, 400, { field: 'html', code: check.reason });
      const runAt = Number(input.runAt);
      if (!Number.isInteger(runAt) || runAt <= Math.floor(Date.now() / 1000)) return fail('Pick a future time.', 400, { field: 'runAt' });
      const idempotencyKey = String(input.idempotencyKey || '').slice(0, 128);
      if (!idempotencyKey) return fail('Missing idempotency key.', 400, { field: 'idempotencyKey' });
      let chatId;
      try { chatId = await resolveTargetCf(env.BOT_TOKEN, input.chatId, userId, fetchImpl); }
      catch (e) { return fail(e.message, 400, { field: e.field || 'chatId' }); }
      try {
        await insertScheduledCf(env, userId, { chatId, html, isRtl: !!input.isRtl, runAt, idempotencyKey });
      } catch {
        return fail('That scheduled message already exists.', 400, { field: 'idempotencyKey' });
      }
      return json({ ok: true });
    }
    case 'listScheduled':
      return json({ ok: true, items: await listScheduledCf(env, userId) });
    case 'cancelScheduled':
      await cancelScheduledCf(env, userId, Number(input.id));
      return json({ ok: true });
    case 'lookupMedia': {
      const fileId = await lookupMediaFileCf(env, userId, String(input.sha256 || ''), String(input.kind || ''));
      return json({ ok: true, fileId });
    }
    default:
      return null;
  }
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function extractFileIds(result) {
  const ids = [];
  const seen = new Set();
  const visit = (value) => {
    if (!value || typeof value !== 'object') return;
    if (typeof value.file_id === 'string' && value.file_id && !seen.has(value.file_id)) {
      seen.add(value.file_id);
      ids.push(value.file_id);
    }
    for (const v of Object.values(value)) visit(v);
  };
  visit(result);
  return ids;
}

/** Defensive capture: only ids Telegram actually returned are stored. */
async function captureMediaFileIds(env, userId, uploads, result) {
  try {
    const byteUploads = (uploads || []).filter((u) => u && u.data);
    if (!byteUploads.length) return;
    const fileIds = extractFileIds(result);
    if (!fileIds.length) return;
    // Pair by upload order when counts line up; otherwise pair the first id
    // with the first bytes upload (single-media sends are the common case).
    for (let i = 0; i < byteUploads.length; i += 1) {
      const u = byteUploads[i];
      const fileId = fileIds.length === byteUploads.length ? fileIds[i] : fileIds[0];
      if (!fileId) continue;
      const bytes = base64ToBytes(u.data);
      const hash = await sha256Hex(bytes);
      await recordMediaFileCf(env, userId, hash, String(u.kind), fileId, bytes.byteLength || base64Size(u.data));
    }
  } catch {
    // Reuse is an optimization; never fail a completed send over it.
  }
}

async function runScheduledCron(env, fetchImpl) {
  const now = Math.floor(Date.now() / 1000);
  await expireStaleScheduledCf(env, now).catch(() => {});
  for (let i = 0; i < 10; i += 1) {
    const row = await claimDueScheduledCf(env, now);
    if (!row) break;
    try {
      const check = validateRichHtml(row.html);
      if (!check.ok) { await finishScheduledCf(env, row.id, 'failed', { lastError: check.message }); continue; }
      const rich_message = buildRichMessageCf(row.html, { isRtl: !!row.is_rtl, uploads: [] });
      const chatIdValue = /^-?\d+$/.test(String(row.chat_id)) ? Number(row.chat_id) : row.chat_id;
      const result = await botApiRich(env.BOT_TOKEN, 'sendRichMessage', { chat_id: chatIdValue, rich_message }, fetchImpl);
      const sentId = result && result.message_id !== undefined ? result.message_id : null;
      await finishScheduledCf(env, row.id, 'sent', { sentMessageId: sentId });
      if (sentId) {
        await recordLastSentCf(env, row.user_id, row.chat_id, sentId).catch(() => {});
        await recordHistoryCf(env, row.user_id, row.chat_id, sentId, row.html).catch(() => {});
      }
    } catch (e) {
      if (e instanceof BotApiError) await finishScheduledCf(env, row.id, 'failed', { lastError: e.description }).catch(() => {});
      else await finishScheduledCf(env, row.id, 'unknown', { lastError: 'Outcome unknown — check the chat before resending.' }).catch(() => {});
    }
  }
}

async function handleApi(env, req, name, fetchImpl) {
  const auth = req.headers.get('Authorization') || '';
  const initData = auth.startsWith('tma ') ? auth.slice(4).trim() : (auth.includes('=') ? auth.trim() : null);
  // Parse body first so __initData (body auth) can be used when the
  // Authorization header was stripped in transit.
  let input = {};
  if (req.method === 'POST') {
    input = await req.clone().json().catch(() => ({}));
  }
  const bodyInitData = typeof input.__initData === 'string' ? input.__initData : null;
  let effectiveInitData = initData || bodyInitData;
  // Normalize transport mangling: quoted (JSON-stringified) or double-encoded
  // initData arrives without a literal 'hash=' — unwrap/decode once.
  if (typeof effectiveInitData === 'string' && effectiveInitData) {
    effectiveInitData = effectiveInitData.trim();
    if (effectiveInitData.startsWith('"')) {
      try { effectiveInitData = JSON.parse(effectiveInitData); } catch { /* keep raw */ }
    }
    if (!effectiveInitData.includes('hash=') && (effectiveInitData.includes('%3D') || effectiveInitData.includes('%26'))) {
      try { effectiveInitData = decodeURIComponent(effectiveInitData); } catch { /* keep raw */ }
    }
  }
  const verified = await verifyInitData(effectiveInitData, env.BOT_TOKEN);
  if (!verified.ok) {
    console.log('auth rejected:', verified.reason);
    return fail('unauthorized (' + verified.reason + ')', 401);
  }
  const userId = verified.user.id;
  // input already parsed above (for __initData fallback)

  switch (name) {
    case 'sendRich':
      return handleSendRich(env, input, userId, fetchImpl);
    case 'sendChecklist':
      return handleSendChecklist(env, input, userId, fetchImpl);
    case 'listInbox':
    case 'deleteInboxItem':
    case 'clearInbox':
    case 'saveLibraryItem':
    case 'listLibrary':
    case 'deleteLibraryItem':
    case 'listHistory':
    case 'deleteMessage':
    case 'sendRichMulti':
    case 'linkCard':
      return handlePhase3(env, name, input, userId, fetchImpl);
    case 'scheduleSend':
    case 'listScheduled':
    case 'cancelScheduled':
    case 'lookupMedia':
      return handleWave4(env, name, input, userId, fetchImpl);
    case 'saveDraft': {
      const html = typeof input.html === 'string' ? input.html : '';
      if (html.length > MAX_HTML_LENGTH * 2) return fail('The draft is too large.', 400, { field: 'html' });
      return json(await saveDraftCf(env, userId, html, sanitizePrefs(input)));
    }
    case 'loadDraft':
      return json(await loadDraftCf(env, userId));
    default:
      return fail('Unknown endpoint.', 404);
  }
}

async function handleWebhook(env, req, fetchImpl) {
  if (env.WEBHOOK_SECRET && req.headers.get('x-telegram-bot-api-secret-token') !== env.WEBHOOK_SECRET) {
    return fail('unauthorized', 401);
  }
  const update = await req.json().catch(() => null);
  const message = update && update.message;
  if (!message || !message.chat || message.chat.type !== 'private') return json({ ok: true });
  const chat_id = message.chat.id;
  const text = (message.text || '').trim();

  if (text === '/new') {
    await deleteDraftCf(env, message.from.id);
    await botApi(env.BOT_TOKEN, 'sendMessage', { chat_id, text: 'Draft cleared. Open the editor to start a new message.' }, fetchImpl);
    return json({ ok: true });
  }
  // Collect-to-editor inbox: any other private text is filed for the sender.
  // Forwarded messages carry `forward_origin`; plain text is collected too.
  // Size-capped so the inbox cannot be used as free unlimited storage.
  if (text && !text.startsWith('/')) {
    const urlMatch = text.match(/https?:\/\/\S+/);
    await addInboxCf(env, message.from.id, text.slice(0, 2000), urlMatch ? urlMatch[0] : null);
    return json({ ok: true });
  }
  if (text.startsWith('/start') || text === '/editor') {
    const url = env.MINI_APP_URL || '';
    if (!/^https:\/\//.test(url)) {
      await botApi(env.BOT_TOKEN, 'sendMessage', { chat_id, text: 'The editor is not configured yet: set MINI_APP_URL and redeploy.' }, fetchImpl);
      return json({ ok: true });
    }
    await botApi(
      env.BOT_TOKEN,
      'sendMessage',
      {
        chat_id,
        text: 'Rich Message Editor — compose formatted messages with a full GUI.',
        reply_markup: { inline_keyboard: [[{ text: '✍️ Open editor', web_app: { url } }]] },
      },
      fetchImpl,
    );
  }
  return json({ ok: true });
}

export default {
  async scheduled(_event, env, ctx) {
    const fetchImpl = ctx && ctx.__fetchImpl ? ctx.__fetchImpl : fetch;
    ctx && ctx.waitUntil && ctx.waitUntil(runScheduledCron(env, fetchImpl));
  },
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const fetchImpl = ctx && ctx.__fetchImpl ? ctx.__fetchImpl : fetch;
    try {
      if (url.pathname.startsWith('/api/')) {
        return await handleApi(env, req, url.pathname.slice(5), fetchImpl);
      }
      if (url.pathname === '/webhook') {
        return await handleWebhook(env, req, fetchImpl);
      }
      // Static assets are served before this Worker is invoked (assets binding);
      // reaching here means the asset was missing — return a JSON 404, not HTML.
      return fail('Not found.', 404);
    } catch (e) {
      console.log('handler error:', e && e.message ? e.message : String(e));
      return fail('Internal error.', 500);
    }
  },
};
