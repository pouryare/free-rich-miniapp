-- Phase 3 (waves 1-3): collect-to-editor inbox, library (templates/named
-- drafts), and sent history. All rows owner-scoped by user_id.

CREATE TABLE IF NOT EXISTS inbox (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL,
  text        TEXT,
  url         TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_inbox_user ON inbox(user_id, id DESC);

CREATE TABLE IF NOT EXISTS library (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL,
  kind        TEXT NOT NULL,
  name        TEXT NOT NULL,
  html        TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  UNIQUE(user_id, kind, name)
);
CREATE INDEX IF NOT EXISTS idx_library_user ON library(user_id, kind, name);

CREATE TABLE IF NOT EXISTS history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL,
  chat_id     TEXT NOT NULL,
  message_id  INTEGER NOT NULL,
  html        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_history_user ON history(user_id, id DESC);
