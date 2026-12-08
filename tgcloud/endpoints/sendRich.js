import { api, BotApiError, EndpointError, InputFile } from "sdk";
import { MAX_UPLOAD_TOTAL_BYTES } from "../lib/limits.js";
import { validateRichHtml, validateUploads } from "../lib/validate.js";
import { buildRichMessage } from "../lib/richbody.js";
import { resolveTarget } from "../lib/target.js";
import { recordLastSent, getLastSent } from "../lib/lastSent.js";
import { recordHistory, recordMediaFile, lookupMediaFile } from "../lib/phase3.js";
import { base64ToBytes } from "../lib/base64.js";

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

  let uploads = input.uploads || [];
  if (Array.isArray(uploads)) {
    const resolved = [];
    for (const u of uploads) {
      if (u && typeof u === "object" && u.fileId && u.sha256) {
        const stored = await lookupMediaFile(userId, String(u.sha256), String(u.kind || ""));
        if (!stored || stored !== String(u.fileId)) {
          throw new EndpointError("A reused file no longer matches. Send the file again.", { field: "uploads" });
        }
        resolved.push({ id: u.id, kind: u.kind, fileId: stored });
      } else {
        resolved.push(u);
      }
    }
    uploads = resolved;
  }
  const up = validateUploads(html, uploads, { maxTotal: MAX_UPLOAD_TOTAL_BYTES, allowFileId: true });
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
      await captureMediaFileIdsTg(userId, uploads, result);
    }
    return { ok: true, message_id: sentId };
  } catch (e) {
    if (e instanceof BotApiError) throw new EndpointError(e.description || "Telegram rejected the message.", { code: e.code });
    throw e;
  }
}

function extractFileIdsTg(result) {
  const ids = [];
  const seen = new Set();
  const visit = (value) => {
    if (!value || typeof value !== "object") return;
    if (typeof value.file_id === "string" && value.file_id && !seen.has(value.file_id)) {
      seen.add(value.file_id);
      ids.push(value.file_id);
    }
    for (const v of Object.values(value)) visit(v);
  };
  visit(result);
  return ids;
}

async function captureMediaFileIdsTg(userId, uploads, result) {
  try {
    const byteUploads = (uploads || []).filter((u) => u && u.data);
    if (!byteUploads.length) return;
    const fileIds = extractFileIdsTg(result);
    if (!fileIds.length) return;
    for (let i = 0; i < byteUploads.length; i += 1) {
      const u = byteUploads[i];
      const fileId = fileIds.length === byteUploads.length ? fileIds[i] : fileIds[0];
      if (!fileId) continue;
      const bytes = base64ToBytes(u.data);
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
      await recordMediaFile(userId, hash, String(u.kind), fileId, bytes.byteLength);
    }
  } catch {
    // Reuse is an optimization; never fail a completed send over it.
  }
}
