import { listLibrary } from "../lib/phase3.js";

export default async function (input, ctx) {
  return { ok: true, items: await listLibrary(ctx.initData.user.id, input.kind ? String(input.kind) : null) };
}
