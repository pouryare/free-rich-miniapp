/**
 * Phase 3 shared helpers for tgcloud: inbox, library, history.
 * Mirrors cloudflare/store.js Phase 3 section — owner-scoped by user id.
 */
import { db } from "sdk";
import { eq, and } from "sdk/db";
import { inbox, library, history, mediaFiles } from "../schema.js";

export async function addInbox(userId, text, url) {
  const createdAt = Math.floor(Date.now() / 1000);
  await db.insert(inbox).values({ userId, text: text || null, url: url || null, createdAt }).run();
}

export async function listInbox(userId) {
  const rows = await db.select().from(inbox).where(eq(inbox.userId, userId)).all();
  return (rows || []).slice(-100).reverse();
}

export async function deleteInboxItem(userId, id) {
  await db.delete(inbox).where(and(eq(inbox.userId, userId), eq(inbox.id, id))).run();
}

export async function clearInbox(userId) {
  await db.delete(inbox).where(eq(inbox.userId, userId)).run();
}

export async function saveLibraryItem(userId, kind, name, html) {
  const createdAt = Math.floor(Date.now() / 1000);
  await db.insert(library).values({ userId, kind, name, html, createdAt })
    .onConflictDoUpdate({ target: [library.userId, library.kind, library.name], set: { html } })
    .run();
  return { ok: true };
}

export async function listLibrary(userId, kind) {
  const cond = kind
    ? and(eq(library.userId, userId), eq(library.kind, kind))
    : eq(library.userId, userId);
  return db.select().from(library).where(cond).all();
}

export async function deleteLibraryItem(userId, id) {
  await db.delete(library).where(and(eq(library.userId, userId), eq(library.id, id))).run();
}

export async function recordHistory(userId, chatId, messageId, html) {
  const createdAt = Math.floor(Date.now() / 1000);
  await db.insert(history).values({ userId, chatId: String(chatId), messageId, html, createdAt }).run();
}

export async function listHistory(userId) {
  const rows = await db.select().from(history).where(eq(history.userId, userId)).all();
  return (rows || []).slice(-50).reverse();
}

// Wave 4: media file_id reuse — owner-scoped by (user, hash, kind).
export async function recordMediaFile(userId, sha256, kind, fileId, size) {
  const createdAt = Math.floor(Date.now() / 1000);
  await db.insert(mediaFiles).values({ userId, sha256, kind, fileId, size: size || 0, createdAt })
    .onConflictDoUpdate({ target: [mediaFiles.userId, mediaFiles.sha256, mediaFiles.kind], set: { fileId, size: size || 0 } })
    .run();
  return { ok: true };
}

export async function lookupMediaFile(userId, sha256, kind) {
  const rows = await db.select().from(mediaFiles)
    .where(and(eq(mediaFiles.userId, userId), eq(mediaFiles.sha256, sha256), eq(mediaFiles.kind, kind)))
    .all();
  return rows && rows[0] ? rows[0].fileId : null;
}
