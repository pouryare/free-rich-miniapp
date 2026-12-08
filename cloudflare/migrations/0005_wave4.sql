-- Wave 4: scheduled sends + media file_id reuse.
-- All rows owner-scoped by user_id.

CREATE TABLE IF NOT EXISTS scheduled_sends (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL,
  chat_id         TEXT NOT NULL,
  html            TEXT NOT NULL,
  is_rtl          INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'queued',
  run_at          INTEGER NOT NULL,
  attempts        INTEGER NOT NULL DEFAULT 0,
  claimed_at      INTEGER,
  sent_message_id INTEGER,
  last_error      TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scheduled_due ON scheduled_sends(status, run_at);
CREATE INDEX IF NOT EXISTS idx_scheduled_user ON scheduled_sends(user_id, run_at);

CREATE TABLE IF NOT EXISTS media_files (
  user_id    INTEGER NOT NULL,
  sha256     TEXT NOT NULL,
  kind       TEXT NOT NULL,
  file_id    TEXT NOT NULL,
  size       INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE(user_id, sha256, kind)
);
CREATE INDEX IF NOT EXISTS idx_media_files_user ON media_files(user_id, sha256, kind);
