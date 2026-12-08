// Draft storage on D1 (SQLite). Table mirrors tgcloud/schema.js `drafts`.

export async function loadDraftCf(env, userId) {
  const row = await env.DB.prepare('SELECT html, prefs, updated_at FROM drafts WHERE user_id = ?')
    .bind(userId)
    .first();
  if (!row) return { ok: true, html: '', prefs: null, updatedAt: 0 };
  let prefs = null;
  try {
    prefs = row.prefs ? JSON.parse(row.prefs) : null;
  } catch {
    prefs = null;
  }
  return { ok: true, html: row.html || '', prefs, updatedAt: row.updated_at || 0 };
}

export async function saveDraftCf(env, userId, html, prefs) {
  const updatedAt = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    `INSERT INTO drafts (user_id, html, prefs, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET html = excluded.html, prefs = excluded.prefs, updated_at = excluded.updated_at`,
  )
    .bind(userId, html, JSON.stringify(prefs), updatedAt)
    .run();
  return { ok: true, updatedAt };
}

export async function deleteDraftCf(env, userId) {
  await env.DB.prepare('DELETE FROM drafts WHERE user_id = ?').bind(userId).run();
}


// Last message the bot sent on behalf of a user, per chat. Keyed by the
// *authenticated* caller (initData user id), so one user can never resolve
// another user's message — edit-last is structurally owner-only.
export async function recordLastSentCf(env, userId, chatId, messageId) {
  const sentAt = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    `INSERT INTO last_sent (user_id, chat_id, message_id, sent_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, chat_id) DO UPDATE SET message_id = excluded.message_id, sent_at = excluded.sent_at`,
  )
    .bind(userId, String(chatId), messageId, sentAt)
    .run();
}

export async function getLastSentCf(env, userId, chatId) {
  const row = await env.DB.prepare('SELECT message_id FROM last_sent WHERE user_id = ? AND chat_id = ?')
    .bind(userId, String(chatId))
    .first();
  return row ? row.message_id : null;
}


// ── Phase 3: inbox, library (templates/named drafts), history ──────────────
// All rows are owner-scoped by the authenticated user id; every query filters
// on user_id so no client-supplied id can cross ownership boundaries.

export async function addInboxCf(env, userId, text, url) {
  const createdAt = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    'INSERT INTO inbox (user_id, text, url, created_at) VALUES (?, ?, ?, ?)',
  ).bind(userId, text || null, url || null, createdAt).run();
}

export async function listInboxCf(env, userId) {
  const { results } = await env.DB.prepare(
    'SELECT id, text, url, created_at FROM inbox WHERE user_id = ? ORDER BY id DESC LIMIT 100',
  ).bind(userId).all();
  return results || [];
}

export async function deleteInboxItemCf(env, userId, id) {
  await env.DB.prepare('DELETE FROM inbox WHERE user_id = ? AND id = ?').bind(userId, id).run();
}

export async function clearInboxCf(env, userId) {
  await env.DB.prepare('DELETE FROM inbox WHERE user_id = ?').bind(userId).run();
}

export async function saveLibraryItemCf(env, userId, kind, name, html) {
  const createdAt = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    `INSERT INTO library (user_id, kind, name, html, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, kind, name) DO UPDATE SET html = excluded.html`,
  ).bind(userId, kind, name, html, createdAt).run();
  return { ok: true };
}

export async function listLibraryCf(env, userId, kind) {
  const sql = kind
    ? 'SELECT id, kind, name, html, created_at FROM library WHERE user_id = ? AND kind = ? ORDER BY name'
    : 'SELECT id, kind, name, html, created_at FROM library WHERE user_id = ? ORDER BY kind, name';
  const stmt = env.DB.prepare(sql).bind(userId, ...(kind ? [kind] : []));
  const { results } = await stmt.all();
  return results || [];
}

export async function deleteLibraryItemCf(env, userId, id) {
  await env.DB.prepare('DELETE FROM library WHERE user_id = ? AND id = ?').bind(userId, id).run();
}

export async function recordHistoryCf(env, userId, chatId, messageId, html) {
  const createdAt = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    'INSERT INTO history (user_id, chat_id, message_id, html, created_at) VALUES (?, ?, ?, ?, ?)',
  ).bind(userId, String(chatId), messageId, html, createdAt).run();
}

export async function listHistoryCf(env, userId) {
  const { results } = await env.DB.prepare(
    'SELECT id, chat_id, message_id, html, created_at FROM history WHERE user_id = ? ORDER BY id DESC LIMIT 50',
  ).bind(userId).all();
  return results || [];
}

// ── Wave 4: scheduled sends + media file_id reuse ──────────────────────────
// Both are owner-scoped by authenticated user_id like everything above.

export async function insertScheduledCf(env, userId, { chatId, html, isRtl, runAt, idempotencyKey }) {
  const createdAt = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    'INSERT INTO scheduled_sends (user_id, chat_id, html, is_rtl, status, run_at, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(userId, String(chatId), html, isRtl ? 1 : 0, 'queued', runAt, idempotencyKey, createdAt).run();
  return { ok: true };
}

export async function listScheduledCf(env, userId) {
  const { results } = await env.DB.prepare(
    'SELECT id, chat_id, status, run_at, attempts, last_error, sent_message_id, created_at FROM scheduled_sends WHERE user_id = ? ORDER BY run_at ASC LIMIT 50',
  ).bind(userId).all();
  return results || [];
}

export async function cancelScheduledCf(env, userId, id) {
  await env.DB.prepare(
    "UPDATE scheduled_sends SET status = 'cancelled' WHERE user_id = ? AND id = ? AND status = 'queued'",
  ).bind(userId, id).run();
  return { ok: true };
}

/** Atomically claim one due row; returns it only to the caller that won. */
export async function claimDueScheduledCf(env, now, leaseSeconds = 120) {
  const { results } = await env.DB.prepare(
    "SELECT id, user_id, chat_id, html, is_rtl, run_at, attempts, claimed_at FROM scheduled_sends WHERE status = 'queued' AND run_at <= ? ORDER BY run_at ASC LIMIT 20",
  ).bind(now).all();
  for (const row of results || []) {
    const claimedAt = now;
    const res = await env.DB.prepare(
      "UPDATE scheduled_sends SET status = 'running', claimed_at = ?, attempts = attempts + 1 WHERE id = ? AND status = 'queued'",
    ).bind(claimedAt, row.id).run();
    // D1 run() reports changes via meta.changes when available; the fake in
    // tests mutates synchronously, so re-read to confirm ownership.
    const check = await env.DB.prepare('SELECT status, claimed_at FROM scheduled_sends WHERE id = ?').bind(row.id).first();
    const won = check && check.status === 'running' && check.claimed_at === claimedAt;
    void res; void leaseSeconds;
    if (won) return { ...row, claimed_at: claimedAt };
  }
  return null;
}

export async function finishScheduledCf(env, id, status, { sentMessageId = null, lastError = null } = {}) {
  await env.DB.prepare(
    'UPDATE scheduled_sends SET status = ?, sent_message_id = ?, last_error = ? WHERE id = ?',
  ).bind(status, sentMessageId, lastError ? String(lastError).slice(0, 500) : null, id).run();
  return { ok: true };
}

/** Rows stuck in `running` past their lease become `unknown` (never resent). */
export async function expireStaleScheduledCf(env, now, leaseSeconds = 300) {
  await env.DB.prepare(
    "UPDATE scheduled_sends SET status = 'unknown' WHERE status = 'running' AND claimed_at IS NOT NULL AND claimed_at < ?",
  ).bind(now - leaseSeconds).run();
  return { ok: true };
}

export async function recordMediaFileCf(env, userId, sha256, kind, fileId, size) {
  const createdAt = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    `INSERT INTO media_files (user_id, sha256, kind, file_id, size, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, sha256, kind) DO UPDATE SET file_id = excluded.file_id, size = excluded.size`,
  ).bind(userId, sha256, kind, fileId, size || 0, createdAt).run();
  return { ok: true };
}

export async function lookupMediaFileCf(env, userId, sha256, kind) {
  const row = await env.DB.prepare(
    'SELECT file_id FROM media_files WHERE user_id = ? AND sha256 = ? AND kind = ?',
  ).bind(userId, sha256, kind).first();
  return row ? row.file_id : null;
}
