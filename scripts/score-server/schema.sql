-- The private database of the score server. Safe to run again.
CREATE TABLE IF NOT EXISTS scores (
  id TEXT PRIMARY KEY, time INTEGER NOT NULL, ip TEXT NOT NULL, net TEXT NOT NULL, device TEXT NOT NULL, details TEXT,
  name TEXT NOT NULL, level TEXT NOT NULL, day TEXT, points INTEGER, ms INTEGER, fastest INTEGER, rounds TEXT,
  flagged INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS scores_time ON scores (time);
CREATE TABLE IF NOT EXISTS bans (net TEXT PRIMARY KEY, name TEXT NOT NULL, since INTEGER NOT NULL, until INTEGER NOT NULL);
-- What a banned player wrote. kept = read by the owner, and the ban stays.
CREATE TABLE IF NOT EXISTS protests (net TEXT PRIMARY KEY, text TEXT NOT NULL, time INTEGER NOT NULL, kept INTEGER NOT NULL DEFAULT 0);
-- Games run by the server, without a name or an IP address. data: see game.js. step goes up with every change.
CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, time INTEGER NOT NULL, data TEXT NOT NULL, step INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS games_time ON games (time);
-- Scores that wait for the owner. state: waiting, approved or rejected. why: the reasons, a list. raw: the result to pass on.
CREATE TABLE IF NOT EXISTS held (id TEXT PRIMARY KEY, time INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'waiting', why TEXT NOT NULL, raw TEXT NOT NULL);
