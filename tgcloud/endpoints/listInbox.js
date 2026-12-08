import { listInbox } from "../lib/phase3.js";

export default async function (input, ctx) {
  return { ok: true, items: await listInbox(ctx.initData.user.id) };
}
