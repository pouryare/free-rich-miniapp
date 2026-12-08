/** Builds Bot API request bodies. Pure apart from the InputFile constructor passed in. */
import { base64ToBytes } from "./base64.js";

export function buildRichMessage(html, { isRtl = false, uploads = [] } = {}, InputFile) {
  const rich = { html };
  if (uploads.length) {
    rich.media = uploads.map((u) => {
      if (u.fileId) {
        return { id: u.id, media: { type: u.kind, media: String(u.fileId) } };
      }
      return {
        id: u.id,
        media: {
          type: u.kind,
          media: new InputFile(base64ToBytes(u.data), safeName(u.name, u.id), { type: String(u.mime || "application/octet-stream") }),
        },
      };
    });
  }
  if (isRtl) rich.is_rtl = true;
  return rich;
}

function safeName(name, fallback) {
  const n = typeof name === "string" ? name.replace(/[\r\n"\\/]+/g, "_").slice(0, 120) : "";
  return n || fallback;
}
