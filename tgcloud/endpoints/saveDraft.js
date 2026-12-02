import { db, EndpointError } from "sdk";
import { drafts } from "../schema.js";
import { MAX_HTML_LENGTH } from "../lib/limits.js";

const PREF_KEYS = ["chatId", "editId", "businessConnectionId", "lang", "rtl"];

export default async function (input, ctx) {
  const userId = ctx.initData.user.id;
  const html = typeof input.html === "string" ? input.html : "";
  if (html.length > MAX_HTML_LENGTH * 2) throw new EndpointError("The draft is too large.", { field: "html" });

  // Only known, short, primitive preference values are stored.
  const prefs = {};
  for (const key of PREF_KEYS) {
    const v = input.prefs && input.prefs[key];
    if (typeof v === "string" && v.length <= 128) prefs[key] = v;
    else if (typeof v === "boolean") prefs[key] = v;
  }
  const updatedAt = Math.floor(Date.now() / 1000);
  await db.insert(drafts)
    .values({ userId, html, prefs, updatedAt })
    .onConflictDoUpdate({ target: drafts.userId, set: { html, prefs, updatedAt } })
    .run();
  return { ok: true, updatedAt };
}
