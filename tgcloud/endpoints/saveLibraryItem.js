import { EndpointError } from "sdk";
import { MAX_HTML_LENGTH } from "../lib/limits.js";
import { saveLibraryItem } from "../lib/phase3.js";

export default async function (input, ctx) {
  const kind = String(input.kind || "");
  const name = String(input.name || "").slice(0, 80);
  const html = typeof input.html === "string" ? input.html : "";
  if (!["template", "draft"].includes(kind) || !name) {
    throw new EndpointError("Invalid library item.", { field: "kind" });
  }
  if (html.length > MAX_HTML_LENGTH * 2) throw new EndpointError("Item is too large.", { field: "html" });
  return saveLibraryItem(ctx.initData.user.id, kind, name, html);
}
