-- Next-episode alerts (Dan, 2026-12-16): the next episode of each anime someone is watching, as their device read it
-- from AniList (the Worker can't reach AniList). The 15-minute cron pushes "Episode N is out" once it has aired, then
-- drops the row; the device uploads the next one. One row per (person, title).
CREATE TABLE airing (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  episode INTEGER NOT NULL,
  airing_at INTEGER NOT NULL, -- Unix seconds
  PRIMARY KEY (user_id, entry_id)
);
CREATE INDEX idx_airing_at ON airing(airing_at);
