# Poll spike decision (2026-12-08)

Question: can the rich-message API carry a poll block, so the editor could
offer one?

Decision: **drop for now.** `InputRichBlock*` types we validate against
(`tgcloud/lib/limits.js` `ALLOWED_TAGS`, `validateRichHtml`) contain no poll
element, and the Bot API rich-message surface used by `sendRichMessage` has
no poll carrier documented in our sources. Inventing one risks server
rejections at send time — the exact failure class this app works hard to
avoid (validate locally, never surprise the user at send).

Revisit only when: a poll element appears in the official Rich HTML
vocabulary (allowed tags) AND an `InputRichBlock*` poll type is documented.
Then it is a one-block addition: serializer tag, validator allowance, editor
extension, palette action — each with tests.
