import { table, text, integer, json } from 'sdk/db';

export const drafts = table('drafts', {
  userId: integer('user_id').primaryKey(),
  html: text('html').notNull(),            // editor HTML (TipTap getHTML), restorable
  prefs: json('prefs'),                    // { chatId, editId, businessConnectionId, lang, rtl }
  updatedAt: integer('updated_at').notNull(),
});

export const lastSent = table('last_sent', {
  userId: integer('user_id').notNull(),
  chatId: text('chat_id').notNull(),
  messageId: integer('message_id').notNull(),
  sentAt: integer('sent_at').notNull(),
});

// Phase 3: collect-to-editor inbox (forwarded/text snippets per user).
export const inbox = table('inbox', {
  id: integer('id').primaryKey(),
  userId: integer('user_id').notNull(),
  text: text('text'),
  url: text('url'),
  createdAt: integer('created_at').notNull(),
});

// Phase 3: templates + named drafts, unique per (user, kind, name).
export const library = table('library', {
  id: integer('id').primaryKey(),
  userId: integer('user_id').notNull(),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  html: text('html').notNull(),
  createdAt: integer('created_at').notNull(),
});

// Phase 3: sent history for send-again.
export const history = table('history', {
  id: integer('id').primaryKey(),
  userId: integer('user_id').notNull(),
  chatId: text('chat_id').notNull(),
  messageId: integer('message_id').notNull(),
  html: text('html').notNull(),
  createdAt: integer('created_at').notNull(),
});

// Wave 4: Telegram file_id per (user, content hash, kind) for upload reuse.
// Scheduling has no tgcloud table: the platform has no cron surface (spike
// decision in docs/superpowers/specs/2026-12-08-wave4-phasec-spikes.md).
export const mediaFiles = table('media_files', {
  userId: integer('user_id').notNull(),
  sha256: text('sha256').notNull(),
  kind: text('kind').notNull(),
  fileId: text('file_id').notNull(),
  size: integer('size').notNull(),
  createdAt: integer('created_at').notNull(),
});
