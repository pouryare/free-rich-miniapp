import { deleteLibraryItem } from "../lib/phase3.js";

export default async function (input, ctx) {
  await deleteLibraryItem(ctx.initData.user.id, Number(input.id));
  return { ok: true };
}
