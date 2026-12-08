// Last message the bot sent on behalf of a user, per chat (tgcloud/D1 parity).
// The lookup is keyed by the authenticated caller, so a user can only ever
// resolve their *own* last message — never someone else's.
import { db } from "sdk";
import { eq, and } from "sdk/db";
import { lastSent } from "../schema.js";

export async function recordLastSent(userId, chatId, messageId) {
  const sentAt = Math.floor(Date.now() / 1000);
  await db.insert(lastSent)
    .values({ userId, chatId: String(chatId), messageId, sentAt })
    .onConflictDoUpdate({ target: [lastSent.userId, lastSent.chatId], set: { messageId, sentAt } })
    .run();
}

export async function getLastSent(userId, chatId) {
  const row = await db.select().from(lastSent)
    .where(and(eq(lastSent.userId, userId), eq(lastSent.chatId, String(chatId))))
    .get();
  return row ? row.messageId : null;
}
