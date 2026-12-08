# Wave 4 Phase C — Spike Decisions

## Spike 1: Rich-media `file_id` reuse

Question: does `sendRichMessage` return a reusable `file_id` for media
attachments, and does a follow-up send accept it as `media.media`?

A live probe needs real media sent through the owner's bot to the owner's
chat, which cannot be run from the dev environment (no bot token, no chat).
Decision: implement reuse **defensively**:

- After a successful rich send with uploads, capture any `file_id` Telegram
  returns for each media item (result payloads vary; accept `file_id` on the
  message media or per-item fields when present).
- Store `(user_id, sha256, kind, file_id, size)`; lookups require all three
  of user + hash + kind to match.
- Reuse path sends `media: "<file_id>"` with no bytes. If Telegram never
  returns an id, the table stays empty and every send takes the existing
  bytes path — zero behavior change, zero risk.
- Hash computed client-side over the raw file bytes (SHA-256); server
  re-derives the hash from received bytes before storing, so a client cannot
  poison another user's (or its own) mapping with a lying hash.

## Spike 2: tgcloud scheduling surface

The tgcloud SDK surface used by this repo (`tgcloud/endpoints/*`,
`tgcloud/lib/*`, `tgcloud/handlers/message.js`) is request-driven only:
endpoints run when called, handlers run on updates. There is no cron or
background-job surface in the code or schema.

Decision:

- **Cloudflare**: full scheduled queue (cron trigger claims due rows,
  state machine `queued → running → sent | failed | unknown | cancelled`).
- **tgcloud**: no execution surface. The client shows scheduling as
  unavailable on tgcloud hosts; no dead rows are created. If a cron surface
  appears later, the same schema/endpoints apply.

## CSV title/header heuristic

Already shipped in Phase A (`detectHeaderRow` in
`web/src/editor/csv-table.js`): the first row with at least two non-empty
cells is the header; preceding non-blank rows become title paragraphs.
No backend change.
