import { deleteInboxItem } from "../lib/phase3.js";

export default async function (input, ctx) {
  await deleteInboxItem(ctx.initData.user.id, Number(input.id));
  return { ok: true };
}
