-- Nexus Intelligence: analytics v2. Additive only.
-- Every change is ADD COLUMN IF NOT EXISTS with a default, so existing rows, data and
-- queries keep working. On PostgreSQL 11+ adding a column with a constant default does not
-- rewrite the table. Nothing is dropped, renamed or re-typed.
--
-- Existing sessions become: is_bot = false (they were all human, because bots were never stored),
-- bot_class / bot_name / source_name / device_confidence / os_confidence = NULL (shown as "Unknown").

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS is_bot            BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS bot_class         TEXT;   -- search_engine | social_preview | monitor | http_client | automation | unknown
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS bot_name          TEXT;   -- e.g. Googlebot, UptimeRobot (from the User-Agent)
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS source_name       TEXT;   -- Google, Instagram, Facebook, Direct, or the referring domain
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS device_confidence TEXT;   -- high | medium | low
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS os_confidence     TEXT;   -- high | medium | low

-- Human-only queries (the dashboard default) scan this partial index.
CREATE INDEX IF NOT EXISTS sessions_human_started_idx ON sessions (started_at) WHERE NOT is_bot;
