import { listHistory } from "../lib/phase3.js";

export default async function (input, ctx) {
  return { ok: true, items: await listHistory(ctx.initData.user.id) };
}
