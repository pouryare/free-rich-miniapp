import { clearInbox } from "../lib/phase3.js";

export default async function (input, ctx) {
  await clearInbox(ctx.initData.user.id);
  return { ok: true };
}
