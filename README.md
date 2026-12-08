# Free Rich Mini App

**A Telegram Mini App port of [TelegramFreeRich](https://github.com/pouryare/TelegramFreeRich) — the rich-message editor, running on Telegram Serverless (tgcloud) or Cloudflare Workers.**

Editing and serialization happen entirely inside the WebView. Only the finished HTML leaves the device, through a serverless endpoint that holds the bot token. **The token never reaches the client.**

> **Fork note.** This is a Mini App port of the desktop Electron app, maintained by [pouryare](https://github.com/pouryare). Version **1.0.0** is the first published release.

![version](https://img.shields.io/badge/version-1.4.0-blue)
![tests](https://img.shields.io/badge/tests-307%20passing-brightgreen)
![bundle](https://img.shields.io/badge/bundle-244%20kB%20gzip-green)

---

## Contents

- [What it does](#what-it-does)
- [Pick a platform](#pick-a-platform)
- [Architecture](#architecture)
- [Quick start](#quick-start)
  - [Option A: Telegram Serverless (tgcloud)](#option-a-telegram-serverless-tgcloud)
  - [Option B: Cloudflare Workers](#option-b-cloudflare-workers)
- [In-app settings (⚙️)](#in-app-settings)
- [Tests](#tests)
- [Notes and limits](#notes-and-limits)
- [Troubleshooting](#troubleshooting)
- [License](#license)

## What it does

Styles (bold / italic / underline / strike / spoiler / mark / sub / sup), headings H1–H6, quotes with attribution, pull quotes, code blocks, dividers, footers, LaTeX formulas, lists and checklists, tables up to 20 columns, photos / video / audio / galleries up to 50 items, maps, live preview, a character counter, and three send modes — **send**, **live draft**, **edit message** — plus a **save draft** button (Ctrl+S works too).

Limits (32,768 characters, 500 blocks, 50 media, 20 columns, disallowed tags, unsafe URLs) are enforced **both** in the client and on the server, from one shared source.

## Pick a platform

The same editor (`web/`) and the same endpoint contract (`sendRich`, `sendChecklist`, `saveDraft`, `loadDraft`) run on either platform. Only the server glue differs:

| | Telegram Serverless (tgcloud) | Cloudflare Workers |
|---|---|---|
| Where it runs | `tgcloud/` — no npm, platform SDK | `cloudflare/` — a Worker + D1 |
| Client transport | `Telegram.Serverless.call` (injected by Telegram) | `fetch('/api/<name>', …)` with an `Authorization: tma <initData>` header |
| Auth | `ctx.initData`, supplied by tgcloud | Worker verifies `initData` itself (HMAC-SHA256, Web Crypto) |
| Bot token | held by tgcloud | `BOT_TOKEN` Worker secret |
| Drafts | internal SQLite (`drafts` table) | D1 (SQLite), same table shape |
| `/start`, `/new` | `tgcloud/handlers/message.js` | `/webhook` endpoint (set via `setWebhook`) |
| Deploy | `npm run deploy` | `npm run deploy:cf` |

The client chooses automatically in [`callEndpoint()`](web/src/lib/tg.js): if `Telegram.Serverless` exists it is used (tgcloud); otherwise the fetch transport is used (Cloudflare or any host serving `/api/*`).

> **One bot, one platform at a time.** A bot token has a single webhook, so a given bot runs on tgcloud **or** Cloudflare — not both. Different bots (or a staged rollout, or a fallback bot) can use either.

## Architecture

| Desktop app (Electron) | This project |
|---|---|
| `src/renderer/` (React + TipTap) | `web/src/` — the Mini App; build output in `dist/`, served from `https://app<app_id>.tgcloud.ai/` (tgcloud) or a `.workers.dev` URL (Cloudflare) |
| `src/shared/html-serializer.js` | `web/src/lib/html-serializer.js` (client side) |
| `src/shared/block-parser.js`, `inline-parser.js` | `web/src/lib/parsers/` (live preview) |
| `src/main/security/validation.js` | `tgcloud/lib/validate.js` + `tgcloud/lib/limits.js` — **one shared source** for client and both servers |
| IPC `tg-api` / `tg-send-upload` | tgcloud: `tgcloud/endpoints/sendRich.js`, `sendChecklist.js` · Cloudflare: `cloudflare/index.js` (`/api/sendRich`, `/api/sendChecklist`) |
| Local settings file | `drafts` table — tgcloud internal SQLite via `saveDraft.js` / `loadDraft.js`; Cloudflare D1 via `cloudflare/store.js` |
| Last sent message (edit-last) | `last_sent` table (user_id + chat_id → message_id) — tgcloud via `tgcloud/lib/lastSent.js`; Cloudflare via `cloudflare/store.js` |
| Bot commands | tgcloud: `tgcloud/handlers/message.js` · Cloudflare: `/webhook` in `cloudflare/index.js` — `/start` sends a `web_app` button, `/new` clears the draft |

```
free-rich-miniapp/
├─ tgcloud/                 # tgcloud deployment (no npm)
│  ├─ endpoints/            # sendRich, sendChecklist, saveDraft, loadDraft
│  ├─ handlers/message.js
│  ├─ lib/                  # limits, validate, base64, richbody, target, config
│  └─ schema.js             # the drafts table
├─ cloudflare/              # Cloudflare Worker deployment
│  ├─ index.js              # /api/* endpoints + /webhook (entry point)
│  ├─ auth.js               # initData verification (HMAC-SHA256, Web Crypto)
│  ├─ botapi.js             # Bot API over fetch (JSON + multipart uploads)
│  ├─ store.js              # drafts on D1
│  └─ migrations/           # 0001_drafts.sql
├─ web/                     # the Mini App (Vite + React + TipTap)
├─ tests/  scripts/         # vitest + a verify script that needs no npm install
├─ wrangler.jsonc           # Cloudflare config (assets = dist/, D1 binding)
└─ tgcloud.jsonc            # { "static": { "source": "dist", "spa": true } }
```

## Quick start

**Prerequisites (both options):** Node.js ≥ 20, a Telegram bot from [@BotFather](https://t.me/BotFather), and `npm install`.

### Option A: Telegram Serverless (tgcloud)

**1. Enable Serverless** — @BotFather → your bot → **Serverless** → on.

**2. Connect the bot** — @BotFather → your bot → Serverless → **CLI Access** → copy the `app<id>:<secret>` token:
```bash
npx tgcloud login
```

**3. First deploy** (to get the Mini App address)
```bash
npm run build             # web/ → dist/
npx tgcloud push          # modules + static files in one atomic batch
npx tgcloud migrate       # create the drafts table
```
`push` prints the address `https://app<app_id>.tgcloud.ai/`.

**4. Register the address**
- Put the real address into `MINI_APP_URL` in `tgcloud/lib/config.js`, then `npx tgcloud push`.
- In @BotFather → your bot → **Bot Settings → Menu Button → Configure Menu Button**, give the same address.

**5. Test without deploying**
```bash
npx tgcloud run endpoints/sendRich '{ html: "<h1>Hello</h1>" }' --ctx '{ initData: { user: { id: 123 } } }'
```
(Replace `123` with your own numeric id so the message really arrives.) Then in Telegram send `/start` → "Open editor" → write something → send.

From then on, every change is `npm run deploy` (build + push).

### Option B: Cloudflare Workers

You need: a [Cloudflare](https://dash.cloudflare.com/sign-up) account and a bot token from @BotFather (`/mybots` → your bot → API Token). Nothing to enable in @BotFather — the Worker is a normal webhook host.

**1. Install and log in**
```bash
npm install
npx wrangler login        # opens the browser; authorize this machine
```

**2. Create the D1 database** (draft storage — mirrors the tgcloud `drafts` table)
```bash
npx wrangler d1 create free-rich-miniapp
```
Wrangler prints a `database_id`. Paste it into `wrangler.jsonc` (it ships with a placeholder `00000000-…`).

**3. Create the drafts table**
```bash
npm run db:cf:migrate     # applies cloudflare/migrations/0001_drafts.sql (remote)
```
(Local dev database: `npm run db:cf:migrate:local`.)

**4. Set the bot token as a secret** (never commit it, never put it in `wrangler.jsonc`)
```bash
npx wrangler secret put BOT_TOKEN
# paste the token from @BotFather when prompted
```

**5. First deploy**
```bash
npm run deploy:cf         # npm run build (web/ → dist/) + wrangler deploy
```
Wrangler prints your URL, e.g. `https://free-rich-miniapp.<your-subdomain>.workers.dev/`.

**6. Point the bot at the Worker**
- Set `MINI_APP_URL` in `wrangler.jsonc` `vars` to that URL (with trailing `/`), then redeploy (`npm run deploy:cf`). The `/start` button uses it.
- Register the webhook:
  ```bash
  curl "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook" -d "url=https://<your-worker-url>/webhook"
  ```
- In @BotFather → your bot → **Bot Settings → Menu Button → Configure Menu Button**, set the same Worker URL.

**7. Test in Telegram** — send `/start` to your bot → "✍️ Open editor" → write something → **Send**. You should get the rich message in your private chat.

**Optional — authenticate the webhook.** Set a secret and pass it to `setWebhook`:
```bash
npx wrangler secret put WEBHOOK_SECRET
curl "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook" -d "url=https://<your-worker>/webhook" -d "secret_token=<that-secret>"
```

**Local development:** `npm run dev:cf` builds once, then serves the Worker + assets locally (Wrangler dev). For a token locally, copy `.dev.vars.example` to `.dev.vars` and fill `BOT_TOKEN` (git-ignored). Note the in-Telegram webview always talks to the deployed URL — local dev is for the HTTP contract and the browser mock.

**Everyday updates:** code or assets change → `npm run deploy:cf`. Schema change → add a file to `cloudflare/migrations/`, then `npm run db:cf:migrate`.

## In-app settings (⚙️)

- **Chat ID** — empty means your own private chat with the bot. For a channel or group you must be an **admin** there and the bot must be a member; the server checks this with `getChatMember`, otherwise any user could make your bot post anywhere.
- **Message ID** — for the "edit an existing message" mode. Leave it empty and, on send, the app asks whether to edit the last message you sent through this bot in that chat; the server resolves it from a per-user record keyed by your authenticated ID, so it can only ever be *your* last message.
- **Business connection ID** — only for the interactive checklist; in the normal case a checklist goes into the message itself as real checkboxes.

## Tests

```bash
npm run verify    # no install needed: 48 tests over the tgcloud layer (Node ≥ 20)
npm test          # vitest: serializer, parsers, client↔server consistency, drafts, i18n, table paste
npm run test:cf   # Cloudflare Worker: initData auth, /api/* contract, D1 round-trip, webhook
```

`verify` covers 22 Rich HTML block types, the 32,768-character limit on `sendRich`, rejection of disallowed tags and URLs, the block / media / column ceilings, destination-chat authorization, and uploads. `npm test` adds 149 jsdom tests, including the table-paste write-back into a real TipTap table. `test:cf` exercises [`cloudflare/index.js`](cloudflare/index.js) with a fake D1 and a fake Telegram `fetch` — `initData` verification (valid / tampered / expired), the 401 path, a send, draft persistence, and the `/webhook` handler.

## Notes and limits

- **Local file upload** — files travel as base64 inside the same endpoint call, so the request body is 4/3 the size of the files. The platform does not document a request size cap; `MAX_UPLOAD_TOTAL_BYTES` (default 20 MB, in `tgcloud/lib/limits.js`) is enforced on the **base64 text** — about 15 MB of files. If a large file errors, lower that number or use an `https` link. On Cloudflare the multipart path in `cloudflare/botapi.js` converts the same base64 payloads to `attach://` parts.
- **Drafts** hold the editor's own HTML; local files (`blob:`) are not saved, because they die with the page.
- **Edit-last is owner-only.** When no Message ID is set, edit mode falls back to the last message this bot sent *on your behalf* in that chat. The record is keyed by your authenticated user ID, so another user can never resolve (let alone edit) your messages — and an explicit Message ID still works exactly as before.
- **Bundle size** — the target is 300 kB gzip. After `npm run build` check Vite's output; if it is larger, drop the TipTap extensions you do not need from `web/src/components/useTfrEditor.js`.
- Outside Telegram (`npm run dev` in a browser) a mock is active: the draft persists in localStorage and sending is refused with "open this app inside Telegram".
- **Table cells are plain text.** Telegram does not render media or inline styles inside a table cell, so the editor refuses formatting and media there instead of silently dropping them.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `/start` answers "not configured yet" | `MINI_APP_URL` still the placeholder | tgcloud: set it in `tgcloud/lib/config.js` and `npx tgcloud push`. Cloudflare: set `vars.MINI_APP_URL` in `wrangler.jsonc` to your Worker URL and redeploy. |
| Editor opens but Send fails with "unauthorized" (Cloudflare) | `initData` check failed | Confirm `BOT_TOKEN` is the token of the bot that owns this Mini App (`wrangler secret put BOT_TOKEN` again). A token from a different bot always fails the HMAC. |
| Sends work on tgcloud but never reach Cloudflare (or vice versa) | Two platforms, one bot | A bot has one webhook. Run the bot on one platform, or use a second bot for the other. |
| `/api/sendRich` returns 401 from a plain browser | No `initData` outside Telegram | Expected — open the Mini App inside Telegram. In a browser the client only offers the local draft mock. |
| Draft save fails with 500 (Cloudflare) | Table missing | `npm run db:cf:migrate` (remote) — and check `database_id` in `wrangler.jsonc` matches the D1 you created. |
| `wrangler deploy` errors on unknown `database_id` | Placeholder kept | Step 2: `wrangler d1 create`, paste the printed id. |
| Webhook never fires | URL or secret mismatch | `setWebhook` URL must be `https://<worker>/webhook`. If `WEBHOOK_SECRET` is set, the header `x-telegram-bot-api-secret-token` must match — re-run `setWebhook` with `secret_token=`. |
| Large upload rejected | `MAX_UPLOAD_TOTAL_BYTES` reached | Lower the file size or send an `https` link instead (see Notes). |

## Changelog

### 1.4.0

- **Wave 5 UX release** (context-aware editor chrome on one shared action registry):
  - **Context dock** — one floating button whose icon follows the caret context (empty / selection / block / table / media / link) and whose popover shows exactly the relevant registry actions: inserts for an empty doc, marks for a selection, block conversions, table ops (incl. Σ/sort/dedupe) in a cell, caption ops on media, and open/copy/edit/remove-link inside a link. Long-press a chip (≥600 ms) to pin it (max 6, on-device); quick tap still runs it. Includes a block edge-tab, one-time hints, and an Accessibility kill switch.
  - **Touch foundation** — popovers/sheets no longer close on the opening tap or on mobile resize (keyboard/WebView jitter); dismissals are pointer-based with a 350 ms opening guard.
  - **Mobile bottom sheets** — Tools, Settings, CSV wizard and the send menu render as swipe-down bottom sheets below 640 px (keyboard-aware height, safe-area padding); centered dialogs on desktop.
  - **Split Send** — the mode pill (icon + label + chevron) sits by the send button and opens the mode/schedule/presets menu; long-pressing send opens it too.
  - **Selection popover** — every mark (bold…marked, code, link, clear) shows its active state; “More” expands block conversions. Table cells allow table ops only (plain text otherwise). Table math also lives in the dock; the old table bubble is gone.
  - **CSV wizard as its own sheet** — one tap from Tools (and from the dock’s empty state), preferences saved on-device.
- Deploy notes: client-only release — no new migrations or endpoints. Cloudflare: `npm run deploy:cf` as usual; tgcloud: `npx tgcloud push` when off the waitlist.

### 1.3.0

- **Wave 4 release** (via `/pourya` audit: `docs/superpowers/specs/2026-12-08-wave4-blueprint.md`):
  - **CSV import wizard** — delimiter sniff (`,` / `;` / tab), header-row detection, title rows become paragraphs above the table, optional empty-column drop and Persian/Arabic digit normalization. Fixes imports of real-world exports (blank leading rows, quoted thousand-separated amounts) that previously failed.
  - **Table math** — Σ totals per column with coverage guard (refuses below 80% numeric coverage), numeric-aware sort asc/desc, exact-duplicate row removal.
  - **Health check before send** — unresolved `{{placeholders}}` block the send; warnings (uncaptioned media, local uploads in draft/edit mode, >200-row tables) confirm once. Duplicate-send guard warns on identical (content + destination) within 10 minutes.
  - **Productivity** — find & replace, auto-snapshot before Clear (10 kept, device-local), writing goal with word count + timer in focus mode, Markdown export, copy-as-rich (HTML + plain text), link-card insert.
  - **Destination presets & `{{placeholders}}`** — named chat/mode/RTL presets and placeholder values, both stored on-device.
  - **Library organization** — local folders, tags and search over templates/snippets/history; margin notes anchored to text excerpts (never travel inside sent messages).
  - **Scheduled sends (Cloudflare only)** — queue a rich message for a future time; server cron claims due items atomically and sends them; timeouts after dispatch are marked `unknown` and never auto-resent. tgcloud has no cron surface today, so scheduling shows an honest "unavailable" state there (see `docs/superpowers/specs/2026-12-08-wave4-phasec-spikes.md`).
  - **Media reuse** — identical files are matched by SHA-256 and re-sent as the stored Telegram `file_id` instead of re-uploading bytes; capture is defensive (server re-derives the hash; sends never fail because of capture).
- Deploy notes: Cloudflare needs `npm run db:cf:migrate` (migration `0005_wave4.sql`: `scheduled_sends`, `media_files`); tgcloud needs `npx tgcloud migrate --yes` (new `media_files` table) — scheduling stays Cloudflare-only.

### 1.2.1

- **Top-bar icons consistent**: outline/focus/tools are now stroke SVG icons matching the rest of the header (the toolbox emoji rendered red on some clients).
- **Meters quiet until needed**: character, block, and media meters (with progress bars) appear only at ≥80% usage.
- **Loading speed**: shimmer skeleton splash that paints instantly and mirrors the editor layout, vendor chunk split for cross-update caching, lazy Preview/Tools/Settings, `modulepreload` hints, sane cache rules (immutable hashed assets, 300 s HTML revalidation), unused TipTap extensions removed after audit, idle prefetch of lazy panels. Cloudflare edge already negotiates brotli/gzip — verified live.

### 1.2.0

- **Waves 1–3 usability release** (via `/pourya` audit): autosave with saved-time indicator, post-send Undo/New actions, non-private destination confirmation, floating selection toolbar, live limit meters (chars/blocks/media), human-readable errors with Retry, smart paste (Markdown/URL lists), typing shortcuts (`#`, `-`, `1.`, `>`, `---`), `/` insert palette, auto-refresh outline navigator, focus mode, smart cleanup with Persian normalization, selection conversions, block duplicate/move/delete.
- **Media & reuse**: multi-file pick (2+ becoming a slideshow), paste/drop media, local-file collages, HTML export/import, CSV-to-table import, shareable fragment draft links, phone/tablet/desktop preview frames with independent light/dark, table header/alignment actions, first-run hints, shortcuts sheet, formula symbol pad, personal signature + snippets, accessibility settings (font size, touch targets, reduced motion), privacy blur, media organisation via block actions.
- **Backend (both platforms)**: collect-to-editor inbox (forward text to the bot), undo-send (`deleteMessage`, owner-only), multi-destination send with per-chat results, templates/named drafts + sent history, SSRF-guarded link cards, offline send outbox with auto-retry on reconnect. Poll blocks were spiked and **dropped** (no poll element in the rich vocabulary yet — see `docs/superpowers/specs/2026-12-08-poll-spike-decision.md`).
- Deploy notes: Cloudflare needs `npm run db:cf:migrate` (migration `0004_phase3.sql`); tgcloud needs `npx tgcloud login`, `npx tgcloud migrate --yes`, `npm run deploy`.

### 1.1.0

- **Cloudflare Workers deployment** alongside Telegram Serverless (tgcloud): Worker + D1 in `cloudflare/`, `wrangler.jsonc` template (secrets live in `wrangler secret` / git-ignored `wrangler.local.jsonc`), host-based transport so one codebase serves both platforms.
- **Edit-last-message**: with no Message ID set, edit mode now asks to edit your own last bot-sent message in that chat (server-resolved `last_sent` record keyed by authenticated user ID — owner-only by construction).
- Distinct auth rejection reasons on the Worker (bad_hash / expired / missing_initdata / no_bot_token) for diagnosable failures.

### 1.0.0

- First published release: TelegramFreeRich editor as a Mini App on Telegram Serverless (tgcloud).

## License

MIT — see [LICENSE](LICENSE). Original project by Aporis3674; this port and its fixes by pouryare.
