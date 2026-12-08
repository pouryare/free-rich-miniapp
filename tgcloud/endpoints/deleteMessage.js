import { api, BotApiError, EndpointError } from "sdk";
import { resolveTarget } from "../lib/target.js";
import { getLastSent } from "../lib/lastSent.js";

/**
 * Undo-send (Phase 3). Input: { chatId?, messageId }
 * Deletes ONLY when messageId is the caller's own recorded last send in that
 * chat — same ownership rule as edit-last, keyed by authenticated user id.
 */
export default async function (input, ctx) {
  const userId = ctx.initData.user.id;
  const messageId = Number(input.messageId);
  if (!Number.isInteger(messageId) || messageId <= 0) {
    throw new EndpointError("Invalid message ID.", { field: "messageId" });
  }
  const chatId = await resolveTarget(input.chatId, userId);
  const last = await getLastSent(userId, chatId);
  if (!last || Number(last) !== messageId) {
    throw new EndpointError("Only a message this bot just sent for you can be undone here.", { field: "messageId" });
  }
  try {
    await api.deleteMessage({ chat_id: chatId, message_id: messageId });
    return { ok: true };
  } catch (e) {
    if (e instanceof BotApiError) throw new EndpointError(e.description || "Telegram refused the delete.", { code: e.code });
    throw e;
  }
}
