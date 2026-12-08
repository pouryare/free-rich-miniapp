CREATE TABLE IF NOT EXISTS last_sent (
  user_id     INTEGER NOT NULL,
  chat_id     TEXT NOT NULL,
  message_id  INTEGER NOT NULL,
  sent_at     INTEGER NOT NULL,
  PRIMARY KEY (user_id, chat_id)
);
