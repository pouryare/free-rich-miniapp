import { lookupMediaFile } from "../lib/phase3.js";

/** Wave 4: return the stored Telegram file_id for (user, sha256, kind). */
export default async function (input, ctx) {
  const userId = ctx.initData.user.id;
  const fileId = await lookupMediaFile(userId, String(input.sha256 || ""), String(input.kind || ""));
  return { ok: true, fileId };
}
