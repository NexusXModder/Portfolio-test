-- Nexus Intelligence: visitor analytics schema (PostgreSQL 14+).
-- Privacy by design: no raw visitor IDs and no full IP addresses are stored.
-- visitor_hash = HMAC(SESSION_SECRET, random browser id); ip_truncated = /24 (IPv4) or /48 (IPv6).

CREATE TABLE IF NOT EXISTS visitors (
  visitor_hash   TEXT PRIMARY KEY CHECK (char_length(visitor_hash) = 64),
  first_seen_at  TIMESTAMPTZ NOT NULL,
  last_seen_at   TIMESTAMPTZ NOT NULL,
  visit_count    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS visitors_last_seen_idx ON visitors (last_seen_at);

CREATE TABLE IF NOT EXISTS sessions (
  id              UUID PRIMARY KEY,                       -- random per browser session, created client-side
  visitor_hash    TEXT NOT NULL REFERENCES visitors (visitor_hash) ON DELETE CASCADE,
  started_at      TIMESTAMPTZ NOT NULL,
  last_seen_at    TIMESTAMPTZ NOT NULL,
  landing_path    TEXT NOT NULL,
  referrer        TEXT,                                   -- origin + path only, never the query string
  referrer_domain TEXT,
  traffic_source  TEXT NOT NULL,                          -- direct | search | social | referral | campaign | paid | email
  utm_source      TEXT,
  utm_medium      TEXT,
  utm_campaign    TEXT,
  utm_term        TEXT,
  utm_content     TEXT,
  country         TEXT,                                   -- from Vercel geo headers (no external provider)
  region          TEXT,
  city            TEXT,
  ip_truncated    TEXT,
  device_category TEXT NOT NULL,                          -- Mobile | Tablet | Desktop
  device_model    TEXT,
  browser         TEXT,
  browser_version TEXT,
  os              TEXT,
  os_version      TEXT,
  user_agent      TEXT,
  screen          TEXT,
  viewport        TEXT,
  pixel_ratio     REAL,
  touch           BOOLEAN,
  cpu_cores       SMALLINT,
  language        TEXT,
  timezone        TEXT,
  connection_type TEXT
);
CREATE INDEX IF NOT EXISTS sessions_started_idx   ON sessions (started_at);
CREATE INDEX IF NOT EXISTS sessions_last_seen_idx ON sessions (last_seen_at);
CREATE INDEX IF NOT EXISTS sessions_visitor_idx   ON sessions (visitor_hash);

CREATE TABLE IF NOT EXISTS page_views (
  event_id    UUID PRIMARY KEY,                           -- client-generated; PRIMARY KEY makes retries idempotent
  session_id  UUID NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  path        TEXT NOT NULL,                              -- pathname + hash (section), never the query string
  title       TEXT,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS page_views_session_idx  ON page_views (session_id);
CREATE INDEX IF NOT EXISTS page_views_occurred_idx ON page_views (occurred_at);

-- Owner-only admin sessions. Only a SHA-256 of the token is stored; logout deletes the row.
CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash   TEXT PRIMARY KEY CHECK (char_length(token_hash) = 64),
  ip_hash      TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_sessions_expires_idx ON admin_sessions (expires_at);

-- Passcode brute-force protection, keyed by HMAC of the client IP.
CREATE TABLE IF NOT EXISTS login_attempts (
  ip_hash           TEXT PRIMARY KEY,
  failures          INTEGER NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_until      TIMESTAMPTZ
);
