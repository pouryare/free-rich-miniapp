import { table, text, integer, json } from 'sdk/db';

export const drafts = table('drafts', {
  userId: integer('user_id').primaryKey(),
  html: text('html').notNull(),            // editor HTML (TipTap getHTML), restorable
  prefs: json('prefs'),                    // { chatId, editId, businessConnectionId, lang, rtl }
  updatedAt: integer('updated_at').notNull(),
});
