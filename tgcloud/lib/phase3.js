/**
 * Phase 3 shared helpers for tgcloud: inbox, library, history.
 * Mirrors cloudflare/store.js Phase 3 section — owner-scoped by user id.
 */
import { db } from "sdk";
import { eq, and } from "sdk/db";
import { inbox, library, history } from "../schema.js";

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
