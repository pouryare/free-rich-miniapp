/**
 * Shared limits and the Rich HTML vocabulary.
 * Pure ES module (no `sdk` import) so the Mini App bundle and the endpoints
 * enforce exactly the same numbers — client-side for UX, server-side for safety.
 */

export const LIMITS = Object.freeze({
  CHARS: 32768,
  BLOCKS: 500,
  MEDIA: 50,
  TABLE_COLUMNS: 20,
  MAP_ZOOM_MIN: 13,
  MAP_ZOOM_MAX: 20,
  CHECKLIST_TASKS: 30,
  CHECKLIST_TASK_CHARS: 100,
});

/** Largest local file per kind, in bytes (Bot API: 50 MB, photos 10 MB). */
export const UPLOAD_LIMITS = Object.freeze({
  photo: 10 * 1024 * 1024,
  video: 50 * 1024 * 1024,
  audio: 50 * 1024 * 1024,
});

/**
 * Ceiling on the base64 payload one sendRich call may carry, in bytes.
 *
 * Files travel as base64 inside the endpoint call, so the request body is 4/3
 * the size of the files themselves: this budget is spent on the encoded text,
 * not the decoded bytes, which leaves room for about 15 MB of files. The
 * platform does not document a request size cap — lower this if large uploads
 * fail on your deployment.
 */
export const MAX_UPLOAD_TOTAL_BYTES = 20 * 1024 * 1024;

/** Hard ceiling on the raw html string (markup included), against abuse. */
export const MAX_HTML_LENGTH = 262144;

/** Every tag the serializer may emit. Anything else is rejected before sending. */
export const ALLOWED_TAGS = Object.freeze([
  "p", "h1", "h2", "h3", "h4", "h5", "h6", "footer",
  "ul", "ol", "li", "input",
  "b", "i", "u", "s", "code", "mark", "sub", "sup", "a",
  "blockquote", "aside", "cite", "pre", "hr", "details", "summary",
  "table", "tr", "th", "td",
  "img", "video", "audio", "figcaption",
  "tg-spoiler", "tg-math", "tg-math-block", "tg-map", "tg-slideshow", "tg-collage",
]);

export const LINK_SCHEMES = ["http:", "https:", "mailto:", "tel:", "tg:"];
export const MEDIA_SCHEMES = ["http:", "https:"];
