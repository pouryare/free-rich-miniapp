import { api, BotApiError, EndpointError, InputFile } from "sdk";
import { validateRichHtml } from "../lib/validate.js";
import { buildRichMessage } from "../lib/richbody.js";
import { resolveTarget } from "../lib/target.js";
import { recordLastSent } from "../lib/lastSent.js";
import { recordHistory } from "../lib/phase3.js";

/**
 * Multi-destination send (Phase 3). Input: { html, chatIds[], isRtl? }
 * Each destination is admin-checked independently; results are reported
 * per destination so partial failure is never disguised as full success.
 */
export default async function (input, ctx) {
  const userId = ctx.initData.user.id;
  const html = typeof input.html === "string" ? input.html.trim() : "";
  const check = validateRichHtml(html);
  if (!check.ok) throw new EndpointError(check.message, { field: "html", code: check.reason });
  const chatIds = Array.isArray(input.chatIds) ? input.chatIds.slice(0, 5) : [];
  if (!chatIds.length) throw new EndpointError("No destinations given.", { field: "chatIds" });

  const rich_message = buildRichMessage(html, { isRtl: !!input.isRtl, uploads: [] }, InputFile);
  const results = [];
  for (const raw of chatIds) {
    try {
      const chatId = await resolveTarget(raw, userId);
      const result = await api.sendRichMessage({ chat_id: chatId, rich_message });
      const sentId = result && result.message_id !== undefined ? result.message_id : null;
      if (sentId) {
        await recordLastSent(userId, chatId, sentId);
        await recordHistory(userId, chatId, sentId, html);
      }
      results.push({ chatId: String(raw), ok: true, message_id: sentId });
    } catch (e) {
      const description = e instanceof BotApiError ? e.description : e.message;
      results.push({ chatId: String(raw), ok: false, description: description || "Failed." });
    }
  }
  return { ok: results.every((r) => r.ok), results };
}
