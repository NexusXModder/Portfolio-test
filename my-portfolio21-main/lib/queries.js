// All SQL lives here. Every value is a bound parameter via the tagged-template
// client, so user input is never concatenated into SQL. Optional filters use the
// pattern `($x::type IS NULL OR column = $x)` so one statement serves every filter combination.
//
// Bot signals are retained in the same analytics views and explicitly flagged for review. Owner traffic is never stored.
import { db } from './db.js';
import { LIVE_WINDOW_SEC, escapeLike } from './analytics.js';

const sql = () => db();
const iso = (d) => d.toISOString();

// ---------- public tracking ----------

export async function upsertVisitor(visitorHash) {
  await sql()`
    INSERT INTO visitors (visitor_hash, first_seen_at, last_seen_at, visit_count)
    VALUES (${visitorHash}, now(), now(), 0)
    ON CONFLICT (visitor_hash) DO UPDATE SET last_seen_at = now()`;
}

// Returns true only when this call created the session row (i.e. a new visit).
export async function upsertSession(s) {
  const [row] = await sql()`
    INSERT INTO sessions (
      id, visitor_hash, started_at, last_seen_at, landing_path, referrer, referrer_domain,
      traffic_source, source_name, utm_source, utm_medium, utm_campaign, utm_term, utm_content,
      country, region, city, ip_truncated, device_category, device_model, device_confidence,
      browser, browser_version, os, os_version, os_confidence, user_agent, screen, viewport,
      pixel_ratio, touch, cpu_cores, language, timezone, connection_type,
      is_bot, bot_class, bot_name
    ) VALUES (
      ${s.id}, ${s.visitorHash}, now(), now(), ${s.landingPath}, ${s.referrer}, ${s.referrerDomain},
      ${s.trafficSource}, ${s.sourceName}, ${s.utm.source}, ${s.utm.medium}, ${s.utm.campaign}, ${s.utm.term}, ${s.utm.content},
      ${s.country}, ${s.region}, ${s.city}, ${s.ipTruncated}, ${s.deviceCategory}, ${s.deviceModel}, ${s.deviceConfidence},
      ${s.browser}, ${s.browserVersion}, ${s.os}, ${s.osVersion}, ${s.osConfidence}, ${s.userAgent}, ${s.screen}, ${s.viewport},
      ${s.pixelRatio}, ${s.touch}, ${s.cpuCores}, ${s.language}, ${s.timezone}, ${s.connectionType},
      ${s.isBot}, ${s.botClass}, ${s.botName}
    )
    ON CONFLICT (id) DO UPDATE SET last_seen_at = now()
    RETURNING (xmax = 0) AS inserted`;
  return Boolean(row?.inserted);
}

export async function incrementVisitCount(visitorHash) {
  await sql()`UPDATE visitors SET visit_count = visit_count + 1 WHERE visitor_hash = ${visitorHash}`;
}

// ON CONFLICT DO NOTHING on the client-generated event_id makes retries and duplicate sends harmless.
export async function insertPageView({ eventId, sessionId, path, title }) {
  await sql()`
    INSERT INTO page_views (event_id, session_id, path, title, occurred_at)
    VALUES (${eventId}, ${sessionId}, ${path}, ${title}, now())
    ON CONFLICT (event_id) DO NOTHING`;
}

// ---------- admin auth & rate limiting ----------

export async function getLoginLock(ipHash) {
  const [row] = await sql()`
    SELECT CEIL(EXTRACT(EPOCH FROM (locked_until - now())))::int AS retry_after
    FROM login_attempts
    WHERE ip_hash = ${ipHash} AND locked_until > now()`;
  return row ? row.retry_after : 0;
}

export async function recordLoginFailure(ipHash, maxFailures, windowMin, lockMin) {
  await sql()`
    INSERT INTO login_attempts (ip_hash, failures, window_started_at, locked_until)
    VALUES (${ipHash}, 1, now(), NULL)
    ON CONFLICT (ip_hash) DO UPDATE SET
      failures = CASE
        WHEN login_attempts.window_started_at < now() - make_interval(mins => ${windowMin})
          OR login_attempts.locked_until <= now()
        THEN 1 ELSE login_attempts.failures + 1 END,
      window_started_at = CASE
        WHEN login_attempts.window_started_at < now() - make_interval(mins => ${windowMin})
          OR login_attempts.locked_until <= now()
        THEN now() ELSE login_attempts.window_started_at END,
      locked_until = CASE
        WHEN (CASE
          WHEN login_attempts.window_started_at < now() - make_interval(mins => ${windowMin})
            OR login_attempts.locked_until <= now()
          THEN 1 ELSE login_attempts.failures + 1 END) >= ${maxFailures}
        THEN now() + make_interval(mins => ${lockMin})
        WHEN login_attempts.locked_until <= now() THEN NULL
        ELSE login_attempts.locked_until END`;
}

export async function clearLoginFailures(ipHash) {
  await sql()`DELETE FROM login_attempts WHERE ip_hash = ${ipHash}`;
}

export async function createAdminSession({ tokenHash, ipHash, maxAgeSec }) {
  await sql()`
    INSERT INTO admin_sessions (token_hash, ip_hash, created_at, last_used_at, expires_at)
    VALUES (${tokenHash}, ${ipHash}, now(), now(), now() + make_interval(secs => ${maxAgeSec}))`;
}

export async function findAdminSession(tokenHash, idleSec) {
  const [row] = await sql()`
    SELECT token_hash, expires_at
    FROM admin_sessions
    WHERE token_hash = ${tokenHash}
      AND expires_at > now()
      AND last_used_at > now() - make_interval(secs => ${idleSec})`;
  if (row) {
    await sql()`
      UPDATE admin_sessions SET last_used_at = now()
      WHERE token_hash = ${tokenHash} AND last_used_at < now() - interval '5 minutes'`;
  }
  return row || null;
}

export async function deleteAdminSession(tokenHash) {
  await sql()`DELETE FROM admin_sessions WHERE token_hash = ${tokenHash}`;
}

// ---------- admin analytics ----------

// Visitors = distinct browsers (visitor_hash). Sessions = visits (one visitor can have several).
// Both exclude bots. Bots are counted separately in botSummary().
export async function summary(start, end) {
  const s = iso(start);
  const e = iso(end);
  const [row] = await sql()`
    WITH ss AS (
      SELECT id, visitor_hash, started_at, last_seen_at
      FROM sessions
      WHERE started_at >= ${s}::timestamptz AND started_at < ${e}::timestamptz
    )
    SELECT
      (SELECT COUNT(*) FROM ss)::int AS sessions,
      (SELECT COUNT(*) FILTER (WHERE is_bot) FROM sessions WHERE started_at >= ${s}::timestamptz AND started_at < ${e}::timestamptz)::int AS bot_sessions,
      (SELECT COUNT(DISTINCT visitor_hash) FROM ss)::int AS unique_visitors,
      (SELECT COALESCE(ROUND(AVG(LEAST(EXTRACT(EPOCH FROM (last_seen_at - started_at)), 14400))), 0) FROM ss)::int AS avg_duration_sec,
      (SELECT COUNT(*) FROM page_views pv JOIN ss ON ss.id = pv.session_id)::int AS page_views,
      (SELECT COUNT(*) FILTER (WHERE v.first_seen_at >= ${s}::timestamptz AND v.first_seen_at < ${e}::timestamptz)
         FROM visitors v WHERE v.visitor_hash IN (SELECT visitor_hash FROM ss))::int AS new_visitors,
      (SELECT COUNT(DISTINCT visitor_hash) FROM sessions
         WHERE last_seen_at >= now() - make_interval(secs => ${LIVE_WINDOW_SEC}))::int AS live_visitors`;
  const unique = row.unique_visitors;
  return {
    sessions: row.sessions,
    uniqueVisitors: unique,
    newVisitors: row.new_visitors,
    returningVisitors: Math.max(0, unique - row.new_visitors),
    pageViews: row.page_views,
    avgDurationSec: row.avg_duration_sec,
    liveVisitors: row.live_visitors,
    botSessions: row.bot_sessions,
  };
}

export async function botSummary(start, end) {
  const [row] = await sql()`
    SELECT COUNT(*)::int AS sessions, COUNT(DISTINCT visitor_hash)::int AS unique_clients
    FROM sessions
    WHERE is_bot AND started_at >= ${iso(start)}::timestamptz AND started_at < ${iso(end)}::timestamptz`;
  return { sessions: row.sessions, uniqueClients: row.unique_clients };
}

// Timezone: started_at is converted to UTC wall-clock time first, then shifted by the viewer's
// offset. This no longer depends on the database's TimeZone setting.
export async function series(start, end, unit, tz) {
  const s = iso(start);
  const e = iso(end);
  const visits = await sql()`
    SELECT to_char(date_trunc(${unit}, (s.started_at AT TIME ZONE 'UTC') + make_interval(mins => ${tz}::int)), 'YYYY-MM-DD"T"HH24:MI') AS bucket,
           COUNT(*)::int AS sessions,
           COUNT(DISTINCT s.visitor_hash)::int AS unique_visitors
    FROM sessions s
    WHERE s.started_at >= ${s}::timestamptz AND s.started_at < ${e}::timestamptz
    GROUP BY 1 ORDER BY 1`;
  const views = await sql()`
    SELECT to_char(date_trunc(${unit}, (s.started_at AT TIME ZONE 'UTC') + make_interval(mins => ${tz}::int)), 'YYYY-MM-DD"T"HH24:MI') AS bucket,
           COUNT(pv.event_id)::int AS page_views
    FROM page_views pv JOIN sessions s ON s.id = pv.session_id
    WHERE s.started_at >= ${s}::timestamptz AND s.started_at < ${e}::timestamptz
    GROUP BY 1`;
  return { visits, views };
}

// One round trip for every breakdown, using UNION ALL over a shared CTE. Humans only.
export async function breakdowns(start, end) {
  const s = iso(start);
  const e = iso(end);
  return sql()`
    WITH ss AS (
      SELECT * FROM sessions WHERE started_at >= ${s}::timestamptz AND started_at < ${e}::timestamptz
    )
    (SELECT 'country' AS dim, COALESCE(country, 'Unknown') AS label, COUNT(*)::int AS n FROM ss GROUP BY 2 ORDER BY 3 DESC LIMIT 15)
    UNION ALL
    (SELECT 'device', COALESCE(device_category, 'Unknown'), COUNT(*)::int FROM ss GROUP BY 2 ORDER BY 3 DESC LIMIT 10)
    UNION ALL
    (SELECT 'browser', COALESCE(browser, 'Unknown'), COUNT(*)::int FROM ss GROUP BY 2 ORDER BY 3 DESC LIMIT 12)
    UNION ALL
    (SELECT 'os', COALESCE(os, 'Unknown'), COUNT(*)::int FROM ss GROUP BY 2 ORDER BY 3 DESC LIMIT 12)
    UNION ALL
    (SELECT 'traffic', COALESCE(traffic_source, 'direct'), COUNT(*)::int FROM ss GROUP BY 2 ORDER BY 3 DESC LIMIT 10)
    UNION ALL
    (SELECT 'source', COALESCE(source_name, 'Unknown (before v2)'), COUNT(*)::int FROM ss GROUP BY 2 ORDER BY 3 DESC LIMIT 15)
    UNION ALL
    (SELECT 'referrer', COALESCE(referrer_domain, 'Direct / none'), COUNT(*)::int FROM ss GROUP BY 2 ORDER BY 3 DESC LIMIT 15)
    UNION ALL
    (SELECT 'resolution', COALESCE(screen, 'Unknown'), COUNT(*)::int FROM ss GROUP BY 2 ORDER BY 3 DESC LIMIT 12)
    UNION ALL
    (SELECT 'landing', landing_path, COUNT(*)::int FROM ss GROUP BY 2 ORDER BY 3 DESC LIMIT 10)`;
}

// Bots by class and name, shown on their own so they never mix with visitor numbers.
export async function botBreakdown(start, end) {
  return sql()`
    SELECT COALESCE(bot_class, 'unknown') AS bot_class, COALESCE(bot_name, 'Unnamed client') AS bot_name,
           COUNT(*)::int AS sessions
    FROM sessions
    WHERE is_bot AND started_at >= ${iso(start)}::timestamptz AND started_at < ${iso(end)}::timestamptz
    GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 20`;
}

export async function recentSessions(start, end, limit = 20) {
  return sql()`
    SELECT s.visitor_hash, s.started_at, s.last_seen_at, s.landing_path, s.country, s.city,
           s.device_category, s.device_confidence, s.browser, s.os, s.os_confidence,
           s.traffic_source, s.source_name, s.referrer_domain, s.is_bot, s.bot_class, s.bot_name,
           (SELECT COUNT(*) FROM page_views pv WHERE pv.session_id = s.id)::int AS page_views
    FROM sessions s
    WHERE s.started_at >= ${iso(start)}::timestamptz AND s.started_at < ${iso(end)}::timestamptz
    ORDER BY s.started_at DESC
    LIMIT ${limit}`;
}

// Shared filter for the visitor table and CSV export. Includes flagged sessions.
export async function visitorRows({ start, end, device, browser, q, asc, limit, offset }) {
  const like = q ? `%${escapeLike(q)}%` : null;
  return sql()`
    SELECT s.visitor_hash, s.ip_truncated, s.country, s.region, s.city, s.is_bot, s.bot_class, s.bot_name,
           s.device_category, s.device_model, s.device_confidence, s.browser, s.browser_version,
           s.os, s.os_version, s.os_confidence, s.screen, s.viewport, s.referrer_domain,
           s.landing_path, s.traffic_source, s.source_name,
           s.utm_source, s.utm_medium, s.utm_campaign, s.started_at, s.last_seen_at,
           GREATEST(0, EXTRACT(EPOCH FROM (s.last_seen_at - s.started_at)))::int AS duration_sec,
           (SELECT COUNT(*) FROM page_views pv WHERE pv.session_id = s.id)::int AS page_views
    FROM sessions s
    WHERE s.started_at >= ${iso(start)}::timestamptz AND s.started_at < ${iso(end)}::timestamptz
      AND (${device}::text IS NULL OR s.device_category = ${device})
      AND (${browser}::text IS NULL OR s.browser = ${browser})
      AND (${like}::text IS NULL
           OR s.ip_truncated ILIKE ${like} OR s.country ILIKE ${like} OR s.city ILIKE ${like}
           OR s.browser ILIKE ${like} OR s.os ILIKE ${like} OR s.device_category ILIKE ${like}
           OR s.referrer_domain ILIKE ${like} OR s.landing_path ILIKE ${like} OR s.traffic_source ILIKE ${like}
           OR s.source_name ILIKE ${like} OR s.bot_class ILIKE ${like} OR s.bot_name ILIKE ${like})
    ORDER BY CASE WHEN ${asc}::boolean THEN s.started_at END ASC, s.started_at DESC
    LIMIT ${limit} OFFSET ${offset}`;
}

export async function visitorCount({ start, end, device, browser, q }) {
  const like = q ? `%${escapeLike(q)}%` : null;
  const [row] = await sql()`
    SELECT COUNT(*)::int AS n
    FROM sessions s
    WHERE s.started_at >= ${iso(start)}::timestamptz AND s.started_at < ${iso(end)}::timestamptz
      AND (${device}::text IS NULL OR s.device_category = ${device})
      AND (${browser}::text IS NULL OR s.browser = ${browser})
      AND (${like}::text IS NULL
           OR s.ip_truncated ILIKE ${like} OR s.country ILIKE ${like} OR s.city ILIKE ${like}
           OR s.browser ILIKE ${like} OR s.os ILIKE ${like} OR s.device_category ILIKE ${like}
           OR s.referrer_domain ILIKE ${like} OR s.landing_path ILIKE ${like} OR s.traffic_source ILIKE ${like}
           OR s.source_name ILIKE ${like} OR s.bot_class ILIKE ${like} OR s.bot_name ILIKE ${like})`;
  return row.n;
}

export async function clearAllAnalytics() {
  // Deleting visitors cascades to sessions and then to page_views (ON DELETE CASCADE).
  await sql()`DELETE FROM visitors`;
}

// ---------- retention ----------

export async function applyRetention(days) {
  await sql()`DELETE FROM visitors WHERE last_seen_at < now() - make_interval(days => ${days})`;
  await sql()`DELETE FROM sessions WHERE last_seen_at < now() - make_interval(days => ${days})`;
  await sql()`DELETE FROM admin_sessions WHERE expires_at < now()`;
  await sql()`DELETE FROM login_attempts WHERE window_started_at < now() - interval '1 day' AND (locked_until IS NULL OR locked_until < now())`;
}
