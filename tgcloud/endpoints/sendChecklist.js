import { api, BotApiError, EndpointError } from "sdk";
import { LIMITS } from "../lib/limits.js";

/** Interactive checklist — needs a business connection and the caller's private chat. */
export default async function (input, ctx) {
  const userId = ctx.initData.user.id;
  const items = Array.isArray(input.items) ? input.items : [];
  if (!items.length || items.length > LIMITS.CHECKLIST_TASKS) {
    throw new EndpointError(`A checklist needs 1–${LIMITS.CHECKLIST_TASKS} tasks.`, { field: "items" });
  }
  if (typeof input.businessConnectionId !== "string" || !/^[A-Za-z0-9_-]{4,128}$/.test(input.businessConnectionId)) {
    throw new EndpointError("Invalid business connection ID.", { field: "businessConnectionId" });
  }
  const tasks = items.map((it, i) => {
    const text = String((it && it.text) || "").slice(0, LIMITS.CHECKLIST_TASK_CHARS);
    if (!text) throw new EndpointError("A task is empty.", { field: "items" });
    return { id: i + 1, text };
  });
  try {
    const result = await api.sendChecklist({
      business_connection_id: input.businessConnectionId,
      chat_id: userId,
      checklist: { title: String(input.title || "Checklist").slice(0, 255), tasks },
    });
    return { ok: true, message_id: result && result.message_id !== undefined ? result.message_id : null };
  } catch (e) {
    if (e instanceof BotApiError) throw new EndpointError(e.description || "Telegram rejected the checklist.", { code: e.code });
    throw e;
  }
}
