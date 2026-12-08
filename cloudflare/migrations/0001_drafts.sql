CREATE TABLE IF NOT EXISTS drafts (
  user_id   INTEGER PRIMARY KEY,
  html      TEXT NOT NULL,
  prefs     TEXT,
  updated_at INTEGER NOT NULL
);
