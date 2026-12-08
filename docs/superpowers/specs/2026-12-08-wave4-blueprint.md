# Wave 4 — Consolidated Blueprint (`/pourya` audit)

Status: **AUDIT COMPLETE — awaiting approval. No implementation started.**
Baseline at audit time: 257 tests passing (194 Vitest + 48 verify + 15 Cloudflare), Cloudflare live, tgcloud deferred (Serverless waitlist).

Routing: `pourya_ui` first (spatial/interaction contract), then `pourya_backend` (data/API serving those states). All 16 wave-4 ideas were accepted by the user on 2026-12-08. Two ideas are spike-gated before any promise: **scheduled queue on tgcloud** and **media `file_id` reuse** (see §7).

---

## 1. Repository audit findings (ground truth)

### UI / client
- [`web/src/App.jsx`](web/src/App.jsx) owns `editor`, `html`, `settings {chatId, editId, businessConnectionId, lang}`, lazy `ToolsSheet`/`Preview`/`Settings`, and the full `handleSend` path (serialize → limit check → `validateRichHtml` → base64 uploads → `callEndpoint`). Any pre-send feature must hook in there, not in `BottomBar`.
- [`web/src/components/ToolsSheet.jsx`](web/src/components/ToolsSheet.jsx) is one scrolling `.sheet` with sections (Files, Share, Signature, Snippets, Inbox, Library, History, Privacy, Accessibility, Shortcuts). CSV import already closes the sheet on success; all import failures map to the single `tools.csvEmpty` toast — wave 4 must introduce distinct error copy for wizard/health/placeholder failures.
- Library UI has **no delete button** although `deleteLibraryItem` exists server-side — wave 4 search/tags work should add it.
- [`web/src/components/TableBubble.jsx`](web/src/components/TableBubble.jsx) only adds/deletes rows/columns. No math, sort, or dedup surface exists.
- [`web/src/editor/cleanup.js`](web/src/editor/cleanup.js) `normalizeFa` handles Arabic→Persian letters but **not digits** — digit normalization is genuinely new.
- Upload registry ([`web/src/editor/uploads.js`](web/src/editor/uploads.js)) is in-memory `Map<blobUrl, {id, kind, file}>`; nothing is hashed or remembered across sends.
- i18n lives in [`web/src/i18n/en.json`](web/src/i18n/en.json) + [`web/src/i18n/fa.json`](web/src/i18n/fa.json); every new string needs both locales.

### Backend
- Cloudflare: [`cloudflare/index.js`](cloudflare/index.js) routes `/api/*` through initData verification; Phase-3 names dispatch at [`cloudflare/index.js`](cloudflare/index.js:193) `handlePhase3` (plus explicit cases in `handleApi`). New Cloudflare endpoints follow that switch.
- [`cloudflare/store.js`](cloudflare/store.js) is fully owner-scoped by authenticated `user_id`; `history` stores full HTML (no content hash — duplicate detection needs a client fingerprint or a new column).
- tgcloud mirrors Cloudflare via endpoint files + [`tgcloud/lib/phase3.js`](tgcloud/lib/phase3.js) + [`tgcloud/schema.js`](tgcloud/schema.js). Any new server feature costs **both** implementations plus mock updates in [`tests/mocks/sdk.js`](tests/mocks/sdk.js).
- `linkCard` exists **only on Cloudflare** ([`cloudflare/linkcard.js`](cloudflare/linkcard.js), SSRF-guarded); tgcloud has no endpoint file. UI must degrade honestly there.
- Upload contract today is bytes-only: [`tgcloud/lib/validate.js`](tgcloud/lib/validate.js) `validateUploads` requires base64 `data` per `tg://<kind>?id=` reference, and both rich-body builders ([`cloudflare/botapi.js`](cloudflare/botapi.js) `buildRichMessageCf`, [`tgcloud/lib/richbody.js`](tgcloud/lib/richbody.js) `buildRichMessage`) embed bytes/`InputFile`. A `file_id` reuse path needs a new validated variant — hence the spike gate.
- `sendRichMulti` deliberately sends `uploads: []` — media and per-destination placeholder values are out of its current contract (§8).

### Known defects/risks the blueprint must respect
1. Empty table cells (`<th></th>`) throw `Invalid content for node tableHeader` on insert — fixed for CSV via `<p></p>` cells; the wizard must reuse `csvToTableHtml`'s output rules, never hand-build cell HTML.
2. Manual HTML import / library load uses `setContent` with no safety snapshot — wave-4 snapshots mitigate.
3. `listHistory` returns full HTML rows (LIMIT 50) — payload grows with history; acceptable at current scale, noted for verification.
4. All CSV errors currently collapse to “looks empty” — misleading copy is a defect wave 4 fixes.

---

## 2. Scope and hard invariants

In scope: all 16 ideas, phased A (client-only) → B (client local metadata) → C (backend, spike-gated). Out of scope: polls, merged cells, AI rewrite, dictation (all killed in brainstorm pre-mortem; merged-cells/AI/dictation remain spike-only if ever revived).

Invariants (must hold on client **and** server where applicable):
1. Every server row/query is scoped by the authenticated `user_id`; no client-supplied id crosses ownership.
2. Margin notes and snapshot contents **never** enter sent/draft/share HTML.
3. Unresolved `{{placeholder}}` tokens block send (health check lists them); replacement values are inserted as plain text, never parsed as HTML.
4. Table cells stay plain text (existing rule). Math/sort/dedup write plain cell text only.
5. Presets/tags/snapshots are device-local metadata; applying a preset never bypasses the non-private destination confirmation.
6. Scheduled sends use an explicit state machine (`queued → running → sent | failed | unknown | cancelled`); a timeout after the Bot API call is `unknown`, never auto-resent (exactly-once is impossible; at-most-once + honest status is the contract).
7. Media reuse only if the spike proves Telegram returns and accepts a reusable `file_id` for rich-media attachments; lookup is scoped `(user_id, sha256)`.
8. Link cards render only server-reduced title/description/image strings; the client never fetches URLs directly.

---

## 3. UI blueprint (per feature, phone-first 390px)

Global placement rules: new Tools actions go in existing `.sheet` sections or new labelled sections stacked vertically; destructive actions (restore snapshot, dedup, delete library item) require the existing `confirm` dialog; every sheet-opening flow closes its sheet on success (the wave-3 CSV lesson).

### A. Spreadsheet & table power
1. **CSV import wizard** (replaces blind import in [`ToolsSheet.jsx`](web/src/components/ToolsSheet.jsx:67)): after file pick, show a preview sheet — horizontally scrollable mini-table, controls: delimiter (Auto/`,`/`;`/Tab), header-row stepper (default: first row with ≥2 non-empty cells; preceding title rows are inserted as paragraphs above the table, fully-blank rows dropped), “drop empty columns” toggle (off by default), “normalize digits” toggle (on by default). Sticky footer: Cancel / Insert table. Warns (non-blocking) above 20 columns or 200 rows. Insert closes wizard + Tools (existing behaviour).
2. **Table math** in [`TableBubble.jsx`](web/src/components/TableBubble.jsx): `Σ` button sums the caret column (numeric-aware parse: Persian/Arabic digits, thousand separators, minus signs); if <80% of non-empty cells parse as numbers it warns instead of guessing. Result goes into a new total row (`Σ` in first cell, value in current column) — deletable, undoable. **Sort ↑/↓** by current column (numeric-aware, blanks last) and **Dedup rows** (exact row text after trim; keeps first) both confirm first.
3. **Digit normalization**: palette action + wizard toggle; converts `۰-۹`/`٠-٩` to ASCII in the selection (or current table column), preserving separators.

### B. Writing comfort
4. **Find & replace**: Tools sheet panel (inputs: Find, Replace; live match count; Replace all). Replacements run as one transaction (single undo). Occurrence navigation/highlight is a stretch goal — count + replace-all ships first.
5. **Snapshots**: Tools section listing timestamped snapshots (localStorage `tfr-snapshots`, cap 10, newest wins eviction). Auto-snapshot before Clear, HTML import, library/history load, and snapshot restore itself. Restore/Delete confirm; restore never discards current work silently.
6. **Pre-send health check**: runs inside `handleSend` after serialization/validation. **Clean messages send immediately (zero added friction).** Only when issues exist: a dialog lists blockers (unresolved placeholders, limit violations already caught earlier) and warnings (media without caption, uploads that cannot be drafted, >200-row table). Buttons: Back to edit / Send anyway (warnings only).
7. **Margin notes**: sidecar in localStorage (`tfr-margin-notes`), anchored by selected-text excerpt + occurrence index; notes are never in editor HTML (invariant 2) — Phase A ships the store + strip guarantee (trivially true), Phase B ships the attach/list UI in Tools (excerpt, jump-to, delete; orphaned notes listed separately).
8. **Writing goal timer**: focus-mode chip (`words / goal · mm:ss`); goal set in Tools (persisted locally); timer runs while focus mode is active and pauses on exit.

### C. Publishing workflow
9. **Destination presets** (Phase B, localStorage `tfr-presets`): `{name, chatId, mode, rtl, businessConnectionId}`; Apply copies into `settings` state (existing confirmation flow still applies at send); Delete per preset.
10. **Placeholders** `{{name}}`: Tools panel lists tokens found in the document with a value input each; Apply replaces in-document as one transaction. Send-time check lives in the health check. Per-destination values for multi-send are deferred (§8).
11. **Duplicate-send guard**: client SHA-256 fingerprint of (serialized HTML + resolved chat + mode) kept in localStorage with timestamp; identical fingerprint to the same chat within 10 minutes → confirm dialog (Send anyway / Cancel). Advisory only; outbox retries bypass it.
12. **Scheduled queue** (Phase C, Cloudflare first): schedule happens from the send flow (datetime picker in the health-check/pre-send area); Tools gains a Scheduled section (list, cancel). tgcloud UI shows an honest “not available on this platform yet” until/if a parity spike succeeds.

### D. Reuse & power tools
13. **Media reuse library** (Phase C, spike-gated): client hashes picked files (SHA-256) before upload; server answers hit/miss; on hit the send references the stored `file_id` and skips base64 entirely.
14. **Link-card insert UI**: Tools input + Fetch → server `linkCard` → preview card (title, description, image if present) → Insert builds a safe blockquote/link block from escaped strings. Cloudflare only initially; on tgcloud the existing mock refusal surfaces as an honest error toast.
15. **Export everywhere**: Download `.md` (Markdown for headings/lists/code/tables/links; media as URLs, `tg://` ids noted as attachments) and Copy-as-rich-text (`ClipboardItem` `text/html` + `text/plain`, graceful fallback toast).
16. **Library folders/tags/search** (Phase B): localStorage sidecar keyed `${kind}:${name}` → `{folder, tags[]}`; search input filters the server list client-side, folder chips + inline tag editing; unfiled items show under “Unfiled”. Also adds the missing Delete button (endpoint already exists).

---

## 4. Backend blueprint (Phase C only; A/B need no server changes)

### 4.1 Media reuse (spike first)
- **Spike**: send a rich photo; inspect the Bot API result for a reusable `file_id`; attempt a second send referencing it. Only on success:
- Schema (both platforms): `media_files(user_id, sha256, kind, file_id, size, created_at, UNIQUE(user_id, sha256))`.
- Contract: client sends `uploads: [{id, kind, sha256, fileId?}]`; server validates either bytes (today's path, then stores returned `file_id`) or `fileId` (lookup must match `(userId, sha256, kind)`, else reject). `validateUploads` gains a reuse branch; both rich-body builders gain a `file_id` variant.
- Multi-send stays bytes-free of uploads until separately approved.

### 4.2 Scheduled sends (Cloudflare first)
- Schema: `scheduled_sends(id, user_id, chat_id, html, is_rtl, uploads_json NULL, status, run_at, attempts, last_error, idempotency_key UNIQUE, claimed_at, sent_message_id, created_at)` + index `(status, run_at)`. Local-file uploads cannot be scheduled (bytes don't survive); scheduling is HTML-only and the health check warns when media is present.
- Endpoints: `scheduleSend`, `listScheduled`, `cancelScheduled` (all owner-scoped; `scheduleSend` reuses `resolveTargetCf` + `validateRichHtml`).
- Worker cron (every minute) claims due rows (`queued → running` with `claimed_at` lease), sends, then `sent` (+ history/last-sent recording identical to normal send) or `failed`; transport timeout after dispatch → `unknown` (no auto-retry). Stale `running` rows older than the lease return to `queued` **only if** outcome is provably unsent — otherwise `unknown`.
- tgcloud: no cron surface is documented; parity is a spike outcome, not a promise.

### 4.3 CSV title/header heuristic (client, Phase A)
Wizard default uses the heuristic in §3.A1; no backend change. This also fixes the real commission-file shape (blank row + name row + header row) without user surgery.

---

## 5. Workflow traces (condensed)

- **CSV happy path**: pick file → wizard preview (delimiter auto = `,`; header default = first ≥2-nonempty row; name row becomes a paragraph above) → Insert → table in doc, sheet closes, toast. Failure: parse error → inline error in wizard, file retained, no partial insert.
- **Table sum**: caret in numeric column → Σ → total row appended. Mixed column → warning toast, nothing written.
- **Send with placeholder**: type → Send → health dialog lists `{{amount}}` unresolved (blocker) → Back → fill in Tools → Send → clean → sent. Duplicate fingerprint within 10 min → confirm → Send anyway proceeds.
- **Snapshot restore**: Tools → Restore → confirm (current doc auto-snapshotted first) → content replaced, toast.
- **Scheduled send**: pick time → row `queued` → cron claims → Bot API → `sent` + history row. Worker restart mid-send → lease expires → `unknown`, user sees it in Scheduled list with “check the chat” copy.
- **Media reuse**: pick same photo twice → second send is a hash hit → no base64 in request → sent via `file_id`.

## 6. Failure analysis

**Pre-mortem** (future failure stories → prevention already in design): wizard overwhelms (defaults + live preview); health dialog becomes nagware (only fires on issues); snapshots balloon localStorage (cap 10 + quota-safe try/catch); preset applies wrong chat (non-private confirmation stands); placeholder value typed as HTML (text-only insertion); schedule double-sends (state machine + `unknown`); reuse sends wrong file (hash+kind+user triple check).

**Post-mortem** (incident reconstructions → guardrails): cron double-fire racing two claims (atomic claim update + lease); snapshot restore clobbering unsent work (pre-restore auto-snapshot + confirm); wizard inserting a 500-row table freezing the WebView (row-count warning + build via one `insertContent`).

**Red-team**: IDOR on scheduled/media/library rows (owner-scoped queries, existing pattern); placeholder/CSV/markdown injection (escape on every render/insert path; cells are text); oversized CSV/hostile file (row/column warnings, existing html caps); SSRF via link-card URL (existing guards, client never fetches); hash-collision reuse (SHA-256 + kind + size sanity); replayed schedule request (idempotency key unique).

## 7. Spike gates (must pass before Phase C promises)

1. **Rich-media `file_id`**: does `sendRichMessage` return one, and does a follow-up send accept it as `media.media`? 
2. **tgcloud scheduling**: is there any cron/background surface? If none, tgcloud schedule stays honestly unavailable.

## 8. Cross-cutting tensions (resolved)

- `sendRichMulti` takes one HTML for all chats → per-destination placeholder values deferred; Phase A applies one value set client-side.
- Media reuse vs multi-send: reuse ships for `sendRich` only; multi-send keeps `uploads: []`.
- Local metadata (presets/tags/snapshots/notes) intentionally does **not** roam across devices — accepted Phase B simplification, stated in UI copy.

## 9. Verification criteria

- Unit: wizard transforms (delimiter/header/title-row/digit cases incl. the real commission file shape), digit parsing/normalization, table math pure helpers, find/replace transaction, snapshot cap/eviction, placeholder extract/resolve/esceaping, health-check classification, Markdown export, sidecar merge.
- Backend (Phase C): owner-scoping + state transitions for schedule endpoints; claim/lease/idempotency; media reuse hit/miss/mismatch; tgcloud mock parity for any new endpoint.
- Manual mobile pass per phase: import commission CSV → table visible; Σ on بدهکار column; sort/dedup; snapshot restore; placeholder block → resolve → send; link card insert (Cloudflare); schedule a 2-minute-out send to own chat.
- Regression: full suite stays green (257 baseline + new), build passes, live Cloudflare deploy verified after each phase.

## 10. Phasing (recommended approval shape)

- **Phase A — client-only, no migrations**: CSV wizard, table math/sort/dedup, digit normalization, find & replace, snapshots, health check, margin-note store (no UI), goal timer, duplicate guard, Markdown/copy-rich export, link-card UI (Cloudflare).
- **Phase B — client local metadata**: destination presets, placeholder panel, library folders/tags/search (+delete button), margin-notes UI.
- **Phase C — backend spikes then build**: media `file_id` reuse; scheduled queue (Cloudflare cron; tgcloud parity only if spike passes).
