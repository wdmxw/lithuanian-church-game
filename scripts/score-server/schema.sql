-- The private database of the score server. Safe to run again.
CREATE TABLE IF NOT EXISTS scores (
  id TEXT PRIMARY KEY, time INTEGER NOT NULL, ip TEXT NOT NULL, net TEXT NOT NULL, device TEXT NOT NULL,
  name TEXT NOT NULL, level TEXT NOT NULL, day TEXT, points INTEGER, ms INTEGER, fastest INTEGER,
  flagged INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS scores_time ON scores (time);
CREATE TABLE IF NOT EXISTS bans (net TEXT PRIMARY KEY, name TEXT NOT NULL, since INTEGER NOT NULL, until INTEGER NOT NULL);
