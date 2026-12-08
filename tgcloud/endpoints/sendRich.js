import { api, BotApiError, EndpointError, InputFile } from "sdk";
import { MAX_UPLOAD_TOTAL_BYTES } from "../lib/limits.js";
import { validateRichHtml, validateUploads } from "../lib/validate.js";
import { buildRichMessage } from "../lib/richbody.js";
import { resolveTarget } from "../lib/target.js";
import { recordLastSent, getLastSent } from "../lib/lastSent.js";
import { recordHistory } from "../lib/phase3.js";

const DRAFT_ID = 1;

/**
 * input: { html, chatId?, mode?: "rich"|"draft"|"edit", messageId?, isRtl?,
 *          uploads?: [{ id, kind, name, mime, data(base64) }] }
 * → { ok: true, message_id }
 */
export default async function (input, ctx) {
  const userId = ctx.initData.user.id;
  const html = typeof input.html === "string" ? input.html.trim() : "";
  const mode = input.mode || "rich";
  if (!["rich", "draft", "edit"].includes(mode)) throw new EndpointError("Unknown send mode.", { field: "mode" });

  const check = validateRichHtml(html);
  if (!check.ok) throw new EndpointError(check.message, { field: "html", code: check.reason });

  const uploads = input.uploads || [];
  const up = validateUploads(html, uploads, { maxTotal: MAX_UPLOAD_TOTAL_BYTES });
  if (!up.ok) throw new EndpointError(up.message, { field: "uploads", code: up.reason });
  if (uploads.length && mode !== "rich") {
    throw new EndpointError("Local files can only be sent with a normal send.", { field: "uploads" });
  }

  const chatId = await resolveTarget(input.chatId, userId);
  const rich_message = buildRichMessage(html, { isRtl: !!input.isRtl, uploads }, InputFile);

  try {
    if (mode === "draft") {
      if (chatId !== userId) throw new EndpointError("Drafts stream into your private chat only.", { field: "chatId" });
      await api.sendRichMessageDraft({ chat_id: userId, draft_id: DRAFT_ID, rich_message });
      return { ok: true, message_id: null };
    }
    if (mode === "edit") {
      // No explicit ID: fall back to the caller's own last bot-sent message
      // in this chat (keyed by authenticated user — owner-only by construction).
      let messageId = Number(input.messageId);
      if (!Number.isInteger(messageId) || messageId <= 0) {
        messageId = await getLastSent(userId, chatId);
        if (!messageId) throw new EndpointError("No recent message to edit. Send one first, or set a message ID in Settings.", { field: "messageId" });
      }
      await api.editMessageText({ chat_id: chatId, message_id: messageId, rich_message });
      return { ok: true, message_id: messageId };
    }
    const result = await api.sendRichMessage({ chat_id: chatId, rich_message });
    const sentId = result && result.message_id !== undefined ? result.message_id : null;
    if (sentId) {
      await recordLastSent(userId, chatId, sentId);
      await recordHistory(userId, chatId, sentId, html);
    }
    return { ok: true, message_id: sentId };
  } catch (e) {
    if (e instanceof BotApiError) throw new EndpointError(e.description || "Telegram rejected the message.", { code: e.code });
    throw e;
  }
}
