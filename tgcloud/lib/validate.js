/**
 * Rich HTML validation — pure, regex-based (the isolate has no DOM).
 * Used by endpoints/sendRich.js and by the Mini App before it sends.
 */
import {
  ALLOWED_TAGS,
  LIMITS,
  LINK_SCHEMES,
  MAX_HTML_LENGTH,
  MEDIA_SCHEMES,
  UPLOAD_LIMITS,
} from "./limits.js";

const TAG_RE = /<\/?([a-zA-Z][\w-]*)/g;
const BLOCK_TAGS = new Set([
  "p", "h1", "h2", "h3", "h4", "h5", "h6", "footer", "ul", "ol", "li", "hr",
  "blockquote", "aside", "pre", "table", "details", "video", "audio",
  "tg-math-block", "tg-map", "tg-slideshow", "tg-collage",
]);
const ENTITIES = { "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "\u0027", "&amp;": "&" };

/** Visible character count: tags removed, entities decoded. */
export function textLength(html) {
  return String(html)
    .replace(/<[^>]*>/g, "")
    .replace(/&(lt|gt|quot|#39|amp);/g, (m) => ENTITIES[m] || m).length;
}

/** Count blocks the same way the client serializer does. */
export function countBlocks(html) {
  let blocks = 0;
  let galleryImgs = 0;
  for (const m of html.matchAll(/<(tg-slideshow|tg-collage)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    galleryImgs += (m[2].match(/<img\b/g) || []).length;
  }
  for (const m of html.matchAll(TAG_RE)) {
    if (m[0][1] === "/") continue;
    if (BLOCK_TAGS.has(m[1].toLowerCase())) blocks += 1;
  }
  const imgs = (html.match(/<img\b/g) || []).length;
  return blocks + (imgs - galleryImgs);
}

export function countMedia(html) {
  return (html.match(/<(img|video|audio)\b/g) || []).length;
}

function maxTableColumns(html) {
  let max = 0;
  for (const m of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = (m[1].match(/<t[hd]\b/g) || []).length;
    if (cells > max) max = cells;
  }
  return max;
}

function schemeOf(url) {
  const m = String(url).trim().match(/^([a-zA-Z][\w+.-]*:)/);
  return m ? m[1].toLowerCase() : "";
}

/**
 * @param {string} html
 * @returns {{ ok: true, chars: number, blocks: number, media: number }
 *   | { ok: false, reason: string, message: string, tag?: string }}
 */
export function validateRichHtml(html) {
  const fail = (reason, message, extra = {}) => ({ ok: false, reason, message, ...extra });
  if (typeof html !== "string" || !html.trim()) return fail("empty", "The message is empty.");
  if (html.length > MAX_HTML_LENGTH) return fail("chars", `HTML must be at most ${LIMITS.CHARS} characters.`);

  const chars = textLength(html);
  if (chars > LIMITS.CHARS) return fail("chars", `HTML must be 1–${LIMITS.CHARS} characters (got ${chars}).`);

  for (const m of html.matchAll(TAG_RE)) {
    const tag = m[1].toLowerCase();
    if (!ALLOWED_TAGS.includes(tag)) return fail("tag", `Unsupported tag <${tag}>.`, { tag });
  }

  for (const m of html.matchAll(/\s(href|src)="([^"]*)"/g)) {
    const value = m[2].replace(/&amp;/g, "&");
    if (m[1] === "href") {
      if (!value.startsWith("#") && !LINK_SCHEMES.includes(schemeOf(value))) {
        return fail("url", "A link uses a scheme Telegram does not accept.");
      }
    } else if (!MEDIA_SCHEMES.includes(schemeOf(value)) && !/^tg:\/\/(photo|video|audio)\?id=[A-Za-z0-9_-]{1,64}$/.test(value)) {
      return fail("url", "A media source is not an http(s) URL or an attached upload.");
    }
  }

  const blocks = countBlocks(html);
  if (blocks > LIMITS.BLOCKS) return fail("blocks", `At most ${LIMITS.BLOCKS} blocks (got ${blocks}).`);
  const media = countMedia(html);
  if (media > LIMITS.MEDIA) return fail("media", `At most ${LIMITS.MEDIA} media items (got ${media}).`);
  if (maxTableColumns(html) > LIMITS.TABLE_COLUMNS) {
    return fail("columns", `Tables may have at most ${LIMITS.TABLE_COLUMNS} columns.`);
  }
  return { ok: true, chars, blocks, media };
}

export const UPLOAD_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Decoded byte length of a base64 string, without decoding it. */
export function base64Size(b64) {
  const s = String(b64);
  const pad = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
  return Math.floor((s.length * 3) / 4) - pad;
}

/**
 * Check the `uploads` array: one entry per local file, each referenced by the
 * html as tg://<kind>?id=<id>, each within its size limit.
 */
export function validateUploads(html, uploads, limits = {}) {
  const fail = (message) => ({ ok: false, reason: "upload", message });
  const maxTotal = limits.maxTotal ?? Infinity;
  const allowFileId = !!limits.allowFileId;
  if (!Array.isArray(uploads)) return fail("Invalid uploads.");
  if (uploads.length > LIMITS.MEDIA) return fail(`At most ${LIMITS.MEDIA} files.`);
  const seen = new Set();
  let total = 0;
  let encoded = 0;
  for (const u of uploads) {
    if (!u || typeof u !== "object") return fail("Invalid upload.");
    if (typeof u.id !== "string" || !UPLOAD_ID.test(u.id) || seen.has(u.id)) return fail("Invalid upload id.");
    seen.add(u.id);
    if (!UPLOAD_LIMITS[u.kind]) return fail("Unsupported upload kind.");
    if (!html.includes(`tg://${u.kind}?id=${u.id}`)) return fail("An upload is not referenced by the message.");
    if (u.fileId) {
      if (!allowFileId) return fail("Invalid file data.");
      if (typeof u.fileId !== "string" || !u.fileId || u.fileId.length > 512) return fail("Invalid reused file.");
      continue;
    }
    if (typeof u.data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(u.data)) return fail("Invalid file data.");
    const size = base64Size(u.data);
    if (size <= 0) return fail("Empty file.");
    if (size > UPLOAD_LIMITS[u.kind]) return fail(`A ${u.kind} exceeds its size limit.`);
    total += size;
    // What actually crosses the wire is the base64 text, which is 4/3 the size
    // of the file. The cap is a request-size guard, so it is enforced on that.
    encoded += u.data.length;
  }
  if (encoded > maxTotal) return fail("The files are too large to send in one message.");
  // every tg:// reference must have a file
  for (const m of html.matchAll(/tg:\/\/(photo|video|audio)\?id=([A-Za-z0-9_-]+)/g)) {
    if (!seen.has(m[2])) return fail("The message references a file that was not uploaded.");
  }
  return { ok: true, total };
}
