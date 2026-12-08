// Tests for the Cloudflare Worker layer. No wrangler/miniflare needed:
// the fetch handler is exercised with a fake D1 and a fake Telegram fetch.
// Run: npm run test:cf   (or: node --test tests/cloudflare/)
import { test } from 'node:test';
import assert from 'node:assert/strict';

// Fake D1: implements prepare/bind/first/run over in-memory maps,
// keyed by SQL keywords (drafts by user_id, last_sent by user_id+chat_id).
function fakeDb() {
  const rows = new Map();        // drafts: user_id -> row
  const lastSent = new Map();    // last_sent: "userId|chatId" -> message_id
  return {
    rows,
    lastSent,
    prepare(sql) {
      const isSelect = /SELECT/i.test(sql);
      const isInsert = /INSERT/i.test(sql);
      const isDelete = /DELETE/i.test(sql);
      const isLastSent = /last_sent/i.test(sql);
      let args = [];
      const stmt = {
        bind(...a) { args = a; return stmt; },
        async first() {
          if (!isSelect) throw new Error('first() on non-select');
          if (isLastSent) {
            const mid = lastSent.get(args[0] + '|' + args[1]);
            return mid === undefined ? null : { message_id: mid };
          }
          const row = rows.get(args[0]);
          return row ? { html: row.html, prefs: row.prefs, updated_at: row.updated_at } : null;
        },
        async run() {
          if (isInsert) {
            if (isLastSent) {
              const [user_id, chat_id, message_id] = args;
              lastSent.set(user_id + '|' + chat_id, message_id);
            } else {
              const [user_id, html, prefs, updated_at] = args;
              rows.set(user_id, { html, prefs, updated_at });
            }
          } else if (isDelete) {
            rows.delete(args[0]);
          }
          return { success: true };
        },
      };
      if (isSelect) stmt.all = async () => ({ results: [...rows.values()] });
      return stmt;
    },
  };
}

const BOT_TOKEN = '111:TESTTOKEN';
const env = () => ({
  BOT_TOKEN,
  MINI_APP_URL: 'https://free-rich-miniapp.example.workers.dev/',
  DB: fakeDb(),
});

async function signInitData(user, authDate) {
  const enc = new TextEncoder();
  const hmac = async (key, msg) => {
    const k = await crypto.subtle.importKey(
      'raw', typeof key === 'string' ? enc.encode(key) : key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
    );
    return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
  };
  const params = {
    user: JSON.stringify(user),
    auth_date: String(authDate),
    query_id: 'AAE',
  };
  const check = Object.entries(params).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = await hmac('WebAppData', BOT_TOKEN);
  const sig = await hmac(secret, check);
  const hash = [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
  return new URLSearchParams({ ...params, hash }).toString();
}

const { default: worker } = await import('../../cloudflare/index.js');
const { verifyInitData } = await import('../../cloudflare/auth.js');

function fakeTelegram(calls) {
  return async (url, opts = {}) => {
    const method = String(url).split('/').pop();
    calls.push({ method, opts, url: String(url) });
    if (method === 'getChatMember') {
      return new Response(JSON.stringify({ ok: true, result: { status: 'member' } }), { headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ ok: true, result: { message_id: 7 } }), { headers: { 'Content-Type': 'application/json' } });
  };
}

async function callApi(e, initData, path, body) {
  const calls = [];
  const req = new Request(`http://localhost/api/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(initData ? { Authorization: `tma ${initData}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const res = await worker.fetch(req, e, { __fetchImpl: fakeTelegram(calls) });
  return { res, calls, data: await res.json() };
}

test('verifyInitData: valid signature passes, tampered fails, expired fails', async () => {
  const user = { id: 12345, first_name: 'Test' };
  const now = Math.floor(Date.now() / 1000);
  const good = await signInitData(user, now);
  const ok = await verifyInitData(good, BOT_TOKEN, { nowSeconds: now });
  assert.equal(ok.ok, true);
  assert.equal(ok.user.id, 12345);

  const tampered = good.replace('Test', 'Evil');
  assert.equal((await verifyInitData(tampered, BOT_TOKEN, { nowSeconds: now })).ok, false);

  const expired = await signInitData(user, now - 25 * 60 * 60);
  assert.equal((await verifyInitData(expired, BOT_TOKEN, { nowSeconds: now, maxAgeSeconds: 24 * 60 * 60 })).ok, false);
  assert.equal((await verifyInitData(good, '999:WRONG', { nowSeconds: now })).ok, false);
  assert.equal((await verifyInitData(null, BOT_TOKEN)).ok, false);
  assert.equal((await verifyInitData(null, BOT_TOKEN)).reason, 'missing_initdata');
  assert.equal((await verifyInitData(good, '')).reason, 'no_bot_token');
});

test('POST /api/sendRich without initData is 401', async () => {
  const { res, data } = await callApi(env(), null, 'sendRich', { html: '<p>hi</p>' });
  assert.equal(res.status, 401);
  assert.equal(data.ok, false);
});

test('POST /api/sendRich with valid initData sends via Bot API', async () => {
  const e = env();
  const init = await signInitData({ id: 12345 }, Math.floor(Date.now() / 1000));
  const { res, data, calls } = await callApi(e, init, 'sendRich', { html: '<p>hello</p>' });
  assert.equal(res.status, 200);
  assert.equal(data.ok, true);
  assert.equal(data.message_id, 7);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /sendRichMessage$/);
  assert.match(calls[0].opts.body, /hello/);
});

test('POST /api/sendRich rejects disallowed tags', async () => {
  const e = env();
  const init = await signInitData({ id: 12345 }, Math.floor(Date.now() / 1000));
  const { res, data } = await callApi(e, init, 'sendRich', { html: '<script>x</script>' });
  assert.equal(res.status, 400);
  assert.equal(data.ok, false);
  assert.equal(data.field, 'html');
});

test('saveDraft + loadDraft round-trip through D1', async () => {
  const e = env();
  const init = await signInitData({ id: 777 }, Math.floor(Date.now() / 1000));
  const saved = await callApi(e, init, 'saveDraft', { html: '<p>draft</p>', prefs: { chatId: '42', evil: '<script>' } });
  assert.equal(saved.data.ok, true);
  assert.ok(saved.data.updatedAt > 0);

  const loaded = await callApi(e, init, 'loadDraft', {});
  assert.equal(loaded.data.html, '<p>draft</p>');
  assert.equal(loaded.data.prefs.chatId, '42');
  assert.equal(loaded.data.prefs.evil, undefined); // sanitized away
});

test('POST /webhook /start replies with the Mini App button', async () => {
  const e = env();
  const calls = [];
  const req = new Request('http://localhost/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { chat: { id: 555, type: 'private' }, from: { id: 555 }, text: '/start' } }),
  });
  const res = await worker.fetch(req, e, { __fetchImpl: fakeTelegram(calls) });
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.match(calls[0].opts.body, /web_app/);
  assert.match(calls[0].opts.body, /free-rich-miniapp\.example\.workers\.dev/);
});

test('POST /webhook ignores group messages', async () => {
  const e = env();
  const calls = [];
  const req = new Request('http://localhost/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { chat: { id: -100, type: 'supergroup' }, from: { id: 1 }, text: '/start' } }),
  });
  const res = await worker.fetch(req, e, { __fetchImpl: fakeTelegram(calls) });
  assert.equal(res.status, 200);
  assert.equal(calls.length, 0);
});

test('edit-last: records sender, resolves owner only, never another user', async () => {
  const e = env();
  const now = Math.floor(Date.now() / 1000);
  const alice = await signInitData({ id: 111 }, now);
  const bob = await signInitData({ id: 222 }, now);

  // Alice sends (recorded against her authenticated id + default chat)
  const sent = await callApi(e, alice, 'sendRich', { html: '<p>mine</p>' });
  assert.equal(sent.data.ok, true);
  assert.equal(sent.data.message_id, 7);

  // Alice edits with NO messageId -> resolves her own last message
  const edited = await callApi(e, alice, 'sendRich', { html: '<p>mine v2</p>', mode: 'edit' });
  assert.equal(edited.data.ok, true);
  assert.equal(edited.data.message_id, 7);
  const editCall = edited.calls.find((c) => String(c.url).includes('editMessageText'));
  assert.ok(editCall, 'editMessageText must be called');
  assert.match(editCall.opts.body, /"message_id":\s*7/);

  // Bob has sent nothing -> same request must NOT touch Alice's message
  const bobEdit = await callApi(e, bob, 'sendRich', { html: '<p>hijack</p>', mode: 'edit' });
  assert.equal(bobEdit.data.ok, false);
  assert.equal(bobEdit.data.field, 'messageId');
  assert.equal(bobEdit.calls.length, 0, 'no Bot API call allowed for non-owner');
});
