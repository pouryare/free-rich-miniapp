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
