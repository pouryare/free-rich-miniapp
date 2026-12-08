import { test } from 'node:test';
import assert from 'node:assert/strict';

// Fake D1 that understands the wave-4 store queries by pattern.
function makeFakeDb() {
  const scheduled = [];
  const mediaFiles = new Map();
  let seq = 1;
  return {
    scheduled,
    mediaFiles,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (/FROM scheduled_sends WHERE id/.test(sql)) {
                const row = scheduled.find((r) => r.id === args[1] && r.user_id === args[0]) || null;
                return row;
              }
              if (/FROM media_files/.test(sql)) {
                const row = mediaFiles.get(`${args[0]}:${args[1]}:${args[2]}`) || null;
                return row ? { file_id: row.file_id } : null;
              }
              return null;
            },
            async all() {
              if (/FROM scheduled_sends/.test(sql)) {
                return { results: scheduled.filter((r) => r.user_id === args[0]) };
              }
              return { results: [] };
            },
            async run() {
              if (/INSERT INTO scheduled_sends/.test(sql)) {
                const [user_id, chat_id, html, is_rtl, status, run_at, idempotency_key, created_at] = args;
                if (scheduled.some((r) => r.idempotency_key === idempotency_key)) {
                  throw new Error('UNIQUE constraint failed: scheduled_sends.idempotency_key');
                }
                scheduled.push({ id: seq++, user_id, chat_id, html, is_rtl, status, run_at, idempotency_key, attempts: 0, claimed_at: null, sent_message_id: null, last_error: null, created_at });
                return { success: true };
              }
              if (/UPDATE scheduled_sends SET status = 'cancelled'/.test(sql)) {
                const [userId, id] = args;
                const row = scheduled.find((r) => r.id === id && r.user_id === userId && r.status === 'queued');
                if (row) row.status = 'cancelled';
                return { success: true };
              }
              if (/INSERT INTO media_files/.test(sql)) {
                const [user_id, sha256, kind, file_id, size, created_at] = args;
                mediaFiles.set(`${user_id}:${sha256}:${kind}`, { user_id, sha256, kind, file_id, size, created_at });
                return { success: true };
              }
              return { success: true };
            },
          };
        },
      };
    },
  };
}

const env = () => ({ DB: makeFakeDb(), BOT_TOKEN: '123:fake' });

test('scheduled sends: insert is owner-scoped and idempotent', async () => {
  const e = env();
  const { insertScheduledCf, listScheduledCf } = await import('../../cloudflare/store.js');
  const row = {
    chatId: '42', html: '<p>hi</p>', isRtl: false, runAt: 9999999999, idempotencyKey: 'k1',
  };
  await insertScheduledCf(e, 7, row);
  const mine = await listScheduledCf(e, 7);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].status, 'queued');
  assert.deepEqual(await listScheduledCf(e, 8), []);
  await assert.rejects(() => insertScheduledCf(e, 7, row));
});

test('media files: store and lookup require user+hash+kind', async () => {
  const e = env();
  const { recordMediaFileCf, lookupMediaFileCf } = await import('../../cloudflare/store.js');
  await recordMediaFileCf(e, 7, 'abc123', 'photo', 'FILEID1', 1234);
  assert.equal(await lookupMediaFileCf(e, 7, 'abc123', 'photo'), 'FILEID1');
  assert.equal(await lookupMediaFileCf(e, 7, 'abc123', 'video'), null);
  assert.equal(await lookupMediaFileCf(e, 8, 'abc123', 'photo'), null);
  assert.equal(await lookupMediaFileCf(e, 7, 'other', 'photo'), null);
});
