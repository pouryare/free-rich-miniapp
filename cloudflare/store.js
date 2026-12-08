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
