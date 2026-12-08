-- Saved page data (web/src/cache.js saved()): one row per page key, reused until its version changes.
-- WITHOUT ROWID so the primary key is the table itself: 1 row written per save, no extra index.
CREATE TABLE IF NOT EXISTS snapshots (
  key TEXT PRIMARY KEY,
  ver TEXT NOT NULL,
  data TEXT NOT NULL,
  saved_at TEXT NOT NULL
) WITHOUT ROWID;
