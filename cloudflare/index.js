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
import { loadDraftCf, saveDraftCf, deleteDraftCf, recordLastSentCf, getLastSentCf } from './store.js';
import { MAX_UPLOAD_TOTAL_BYTES, MAX_HTML_LENGTH, LIMITS } from '../tgcloud/lib/limits.js';
import { validateRichHtml, validateUploads } from '../tgcloud/lib/validate.js';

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

  const uploads = input.uploads || [];
  const up = validateUploads(html, uploads, { maxTotal: MAX_UPLOAD_TOTAL_BYTES });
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
    if (sentId) await recordLastSentCf(env, userId, chatId, sentId);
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
