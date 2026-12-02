/**
 * Who may the bot post to on behalf of the caller?
 * The bot token lives server-side, so an unrestricted `chatId` would let any
 * Mini App user make the bot write anywhere. Allowed: the caller's own private
 * chat, or a chat where Telegram says the caller is creator/administrator.
 */
import { api, EndpointError } from "sdk";

export async function resolveTarget(chatId, userId) {
  if (chatId === undefined || chatId === null || chatId === "") return userId;
  const raw = typeof chatId === "string" ? chatId.trim() : chatId;
  if (typeof raw === "number" ? !Number.isSafeInteger(raw) : !/^(-?\d+|@\w{5,})$/.test(raw)) {
    throw new EndpointError("Invalid chat ID.", { field: "chatId" });
  }
  if (String(raw) === String(userId)) return userId;
  let member;
  try {
    member = await api.getChatMember({ chat_id: raw, user_id: userId });
  } catch {
    throw new EndpointError("The bot cannot access that chat. Add it first.", { field: "chatId" });
  }
  if (!member || (member.status !== "creator" && member.status !== "administrator")) {
    throw new EndpointError("Only chat administrators can post there through this bot.", { field: "chatId" });
  }
  return typeof raw === "string" && /^-?\d+$/.test(raw) ? Number(raw) : raw;
}
