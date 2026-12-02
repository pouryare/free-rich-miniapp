import { db } from "sdk";
import { eq } from "sdk/db";
import { drafts } from "../schema.js";

export default async function (_input, ctx) {
  const row = await db.select().from(drafts).where(eq(drafts.userId, ctx.initData.user.id)).get();
  if (!row) return { ok: true, html: "", prefs: null, updatedAt: 0 };
  return { ok: true, html: row.html, prefs: row.prefs || null, updatedAt: row.updatedAt };
}
