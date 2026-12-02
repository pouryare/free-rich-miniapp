# Free Rich Mini App

**A Telegram Mini App port of [TelegramFreeRich](https://github.com/pouryare/TelegramFreeRich) — the rich-message editor, running on Telegram Serverless.**

Editing and serialization happen entirely inside the WebView. Only the finished HTML leaves the device, through a serverless endpoint that holds the bot token. **The token never reaches the client.**

> **Fork note.** This is a Mini App port of the desktop Electron app, maintained by [pouryare](https://github.com/pouryare). Version **1.0.0** is the first published release.

![version](https://img.shields.io/badge/version-1.0.0-blue)
![tests](https://img.shields.io/badge/tests-197%20passing-brightgreen)
![bundle](https://img.shields.io/badge/bundle-241%20kB%20gzip-green)

---

## What it does

Styles (bold / italic / underline / strike / spoiler / mark / sub / sup), headings H1–H6, quotes with attribution, pull quotes, code blocks, dividers, footers, LaTeX formulas, lists and checklists, tables up to 20 columns, photos / video / audio / galleries up to 50 items, maps, live preview, a character counter, and three send modes — **send**, **live draft**, **edit message** — plus a **save draft** button (Ctrl+S works too).

Limits (32,768 characters, 500 blocks, 50 media, 20 columns, disallowed tags, unsafe URLs) are enforced **both** in the client and on the server, from one shared source.

## Architecture

| Desktop app (Electron) | This project |
|---|---|
| `src/renderer/` (React + TipTap) | `web/src/` — the Mini App; build output in `dist/`, served from `https://app<app_id>.tgcloud.ai/` |
| `src/shared/html-serializer.js` | `web/src/lib/html-serializer.js` (client side) |
| `src/shared/block-parser.js`, `inline-parser.js` | `web/src/lib/parsers/` (live preview) |
| `src/main/security/validation.js` | `tgcloud/lib/validate.js` + `tgcloud/lib/limits.js` — **one shared source** for client and server |
| IPC `tg-api` / `tg-send-upload` | `tgcloud/endpoints/sendRich.js`, `sendChecklist.js` |
| Local settings file | `drafts` table in the internal SQLite, via `saveDraft.js` / `loadDraft.js` |
| Bot commands | `tgcloud/handlers/message.js` — `/start` sends a `web_app` button, `/new` clears the draft |

```
free-rich-miniapp/
├─ tgcloud/                 # the only part that runs on the platform (no npm)
│  ├─ endpoints/            # sendRich, sendChecklist, saveDraft, loadDraft
│  ├─ handlers/message.js
│  ├─ lib/                  # limits, validate, base64, richbody, target, config
│  └─ schema.js             # the drafts table
├─ web/                     # the Mini App (Vite + React + TipTap)
├─ tests/  scripts/         # vitest + a verify script that needs no npm install
└─ tgcloud.jsonc            # { "static": { "source": "dist", "spa": true } }
```

## Setup, step by step

**1. Enable Serverless** — @BotFather → your bot → **Serverless** → on.

**2. Install** (Node.js ≥ 20)
```bash
npm install
npx tgcloud init          # only if you need tgcloud.jsonc / docs; it will not overwrite existing files
```

**3. Connect the bot** — @BotFather → your bot → Serverless → **CLI Access** → copy the `app<id>:<secret>` token:
```bash
npx tgcloud login
```

**4. First deploy** (to get the Mini App address)
```bash
npm run build             # web/ → dist/
npx tgcloud push          # modules + static files in one atomic batch
npx tgcloud migrate       # create the drafts table
```
`push` prints the address `https://app<app_id>.tgcloud.ai/`.

**5. Register the address**
- Put the real address into `MINI_APP_URL` in `tgcloud/lib/config.js`, then `npx tgcloud push`.
- In @BotFather → your bot → **Bot Settings → Menu Button → Configure Menu Button**, give the same address.

**6. Test without deploying**
```bash
npx tgcloud run endpoints/sendRich '{ html: "<h1>Hello</h1>" }' --ctx '{ initData: { user: { id: 123 } } }'
```
(Replace `123` with your own numeric id so the message really arrives.) Then in Telegram send `/start` → "Open editor" → write something → send.

From then on, every change is `npm run deploy` (build + push).

## In-app settings (⚙️)

- **Chat ID** — empty means your own private chat with the bot. For a channel or group you must be an **admin** there and the bot must be a member; the server checks this with `getChatMember`, otherwise any user could make your bot post anywhere.
- **Message ID** — for the "edit an existing message" mode.
- **Business connection ID** — only for the interactive checklist (`sendChecklist`); in the normal case a checklist goes into the message itself as real checkboxes.

## Notes and limits

- **Local file upload** — files travel as base64 inside the same endpoint call, so the request body is 4/3 the size of the files. The platform does not document a request size cap; `MAX_UPLOAD_TOTAL_BYTES` (default 20 MB, in `tgcloud/lib/limits.js`) is enforced on the **base64 text** — about 15 MB of files. If a large file errors, lower that number or use an `https` link.
- **Drafts** hold the editor's own HTML; local files (`blob:`) are not saved, because they die with the page.
- **Bundle size** — the target is 300 kB gzip. After `npm run build` check Vite's output; if it is larger, drop the TipTap extensions you do not need from `web/src/components/useTfrEditor.js`.
- Outside Telegram (`npm run dev` in a browser) a mock is active: the draft persists in localStorage and sending is refused with "open this app inside Telegram".
- **Table cells are plain text.** Telegram does not render media or inline styles inside a table cell, so the editor refuses formatting and media there instead of silently dropping them.

## Tests

```bash
npm run verify    # no install needed: 48 tests over the tgcloud layer (Node ≥ 20)
npm test          # vitest: serializer, parsers, client↔server consistency, drafts, i18n, table paste
```

`verify` covers 22 Rich HTML block types, the 32,768-character limit on `sendRich`, rejection of disallowed tags and URLs, the block / media / column ceilings, destination-chat authorization, and uploads. `npm test` adds 149 jsdom tests, including the table-paste write-back into a real TipTap table.

## Appendix: moving the backend to another platform

`Telegram.WebApp.Serverless.call` exists only on tgcloud. On another platform the client must `fetch` and send `initData` with the request, and the server must validate it itself (HMAC with the bot token). The logic in `tgcloud/lib/validate.js` and `limits.js` is reusable unchanged (pure ES modules).

```js
// client (any platform)
fetch('/api/sendRich', { method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: 'tma ' + Telegram.WebApp.initData },
  body: JSON.stringify({ html }) });
```

**Cloudflare Workers** — the best fit; set `BOT_TOKEN` as a secret and verify `initData` with Web Crypto:
```js
import { validateRichHtml } from './tgcloud/lib/validate.js';
export default { async fetch(req, env) {
  const user = await verifyInitData(req.headers.get('Authorization')?.slice(4), env.BOT_TOKEN); // HMAC-SHA256, key = HMAC("WebAppData", token)
  const { html } = await req.json(); const v = validateRichHtml(html);
  if (!user || !v.ok) return Response.json({ ok: false, description: v?.message ?? 'unauthorized' }, { status: 400 });
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendRichMessage`, { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: user.id, rich_message: { html } }) });
  return new Response(r.body, r);
} };
```

**AWS Lambda** (Function URL, Node 20) — the same logic; the token goes in an environment variable or Secrets Manager.

---

## License

MIT — see [LICENSE](LICENSE). Original project by Aporis3674; this port and its fixes by pouryare.