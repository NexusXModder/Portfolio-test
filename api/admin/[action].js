// Private admin API. One serverless function routes every admin action so the
// Vercel deployment stays small. Every action except login/session/dashboard needs a valid session.
import { randomBytes } from 'node:crypto';
import { verifyTurnstile } from '../../lib/turnstile.js';
import { readFile } from 'node:fs/promises';
import { ConfigError } from '../../lib/errors.js';
import {
  ADMIN_IDLE_TIMEOUT_SEC,
  ADMIN_SESSION_MAX_AGE_SEC,
  LOGIN_MAX_FAILURES,
  LOGIN_WINDOW_MIN,
  LOGIN_LOCK_MIN,
  buildAdminCookie,
  checkPasscode,
  getClientIp,
  hmac,
  isSameOriginRequest,
  newSessionToken,
  readAdminCookie,
  sha256,
  signSessionToken,
  verifySessionToken,
} from '../../lib/security.js';
import { csvCell, formatDhaka, formatUtc, resolveRange } from '../../lib/analytics.js';
import * as q from '../../lib/queries.js';

const DASHBOARD_FILE = new URL('../../private-admin/dashboard.html', import.meta.url);
const CLEAR_PHRASE = 'DELETE ALL ANALYTICS';
const EXPORT_LIMIT = 50000;
const DEVICES = ['Mobile', 'Tablet', 'Desktop'];

const send = (res, status, body) => res.status(status).json(body);
const displayId = (visitorHash) => `NX-${String(visitorHash).slice(0, 8).toUpperCase()}`;
const major = (v) => (v ? String(v).split('.')[0] : '');

function readBody(req) {
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return {};
    }
  }
  return body && typeof body === 'object' ? body : {};
}

async function currentAdmin(req) {
  const token = verifySessionToken(readAdminCookie(req));
  if (!token) return null;
  return q.findAdminSession(sha256(token), ADMIN_IDLE_TIMEOUT_SEC);
}

function filtersFrom(query) {
  const range = resolveRange(String(query.range || '30d'), query.from, query.to, Number(query.tz || 0));
  return {
    range,
    start: range.start,
    end: range.end,
    device: DEVICES.includes(query.device) ? query.device : null,
    browser: typeof query.browser === 'string' && query.browser ? query.browser.slice(0, 40) : null,
    q: typeof query.q === 'string' && query.q.trim() ? query.q.trim().slice(0, 100) : null,
    asc: query.sort === 'oldest',
  };
}

// ---------- auth ----------

async function login(req, res) {
  const ipHash = hmac('ip', getClientIp(req));

  // The login page uses this read-only endpoint to restore an active lock after reload.
  if (req.method === 'GET') {
    const retryAfter = await q.getLoginLock(ipHash);
    res.setHeader('Cache-Control', 'no-store');
    if (retryAfter > 0) res.setHeader('Retry-After', String(retryAfter));
    return send(res, 200, { retryAfter });
  }

  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
  if (!isSameOriginRequest(req)) return send(res, 403, { error: 'Forbidden.' });

  const retryAfter = await q.getLoginLock(ipHash);
  if (retryAfter > 0) {
    res.setHeader('Retry-After', String(retryAfter));
    return send(res, 429, { error: 'Access temporarily unavailable.', retryAfter });
  }

  const { passcode, turnstileToken } = readBody(req);
  if (typeof passcode !== 'string' || passcode.length === 0 || passcode.length > 256) {
    return send(res, 400, { error: 'Enter your passcode.' });
  }
  if (!process.env.TURNSTILE_SECRET_KEY) {
    return send(res, 503, { error: 'Verification is temporarily unavailable.' });
  }
  const hostname = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  const verified = await verifyTurnstile({
    token: turnstileToken,
    secret: process.env.TURNSTILE_SECRET_KEY,
    hostname,
  });
  if (!verified) {
    return send(res, 403, { error: 'Verification failed. Please try again.' });
  }

  if (!checkPasscode(passcode)) {
    await q.recordLoginFailure(ipHash, LOGIN_MAX_FAILURES, LOGIN_WINDOW_MIN, LOGIN_LOCK_MIN);
    await new Promise((resolve) => setTimeout(resolve, 400)); // slows scripted guessing
    const retryAfter = await q.getLoginLock(ipHash);
    if (retryAfter > 0) {
      res.setHeader('Retry-After', String(retryAfter));
      return send(res, 429, { error: 'Access temporarily unavailable.', retryAfter });
    }
    return send(res, 401, { error: 'Incorrect passcode.' });
  }

  await q.clearLoginFailures(ipHash);
  const token = newSessionToken();
  await q.createAdminSession({ tokenHash: sha256(token), ipHash, maxAgeSec: ADMIN_SESSION_MAX_AGE_SEC });
  res.setHeader('Set-Cookie', buildAdminCookie(req, signSessionToken(token), ADMIN_SESSION_MAX_AGE_SEC));
  return send(res, 200, { ok: true });
}

async function logout(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
  if (!isSameOriginRequest(req)) return send(res, 403, { error: 'Forbidden.' });
  const token = verifySessionToken(readAdminCookie(req));
  if (token) await q.deleteAdminSession(sha256(token));
  res.setHeader('Set-Cookie', buildAdminCookie(req, '', 0));
  return send(res, 200, { ok: true });
}

async function session(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed.' });
  const admin = await currentAdmin(req);
  return send(res, 200, { authenticated: Boolean(admin) });
}

async function dashboard(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed.' });
  if (!(await currentAdmin(req))) {
    res.setHeader('Location', '/nexus-intelligence/');
    return res.status(302).end();
  }
  const nonce = randomBytes(16).toString('base64');
  const html = (await readFile(DASHBOARD_FILE, 'utf8')).replaceAll('__CSP_NONCE__', nonce);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      `script-src 'self' 'nonce-${nonce}'`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      'font-src https://fonts.gstatic.com',
      "img-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "form-action 'self'",
    ].join('; ')
  );
  return res.status(200).send(html);
}

// ---------- data ----------

async function stats(req, res, f) {
  const grain = ['day', 'week', 'month'].includes(req.query.grain) ? req.query.grain : 'day';
  const [summary, series, breakdownRows, recent, bots, botRows] = await Promise.all([
    q.summary(f.start, f.end),
    q.series(f.start, f.end, grain, f.range.tz),
    q.breakdowns(f.start, f.end),
    q.recentSessions(f.start, f.end, 20),
    q.botSummary(f.start, f.end),
    q.botBreakdown(f.start, f.end),
  ]);

  const groups = {};
  for (const r of breakdownRows) {
    (groups[r.dim] ||= []).push({ label: r.label, count: r.n });
  }

  const viewsByBucket = new Map(series.views.map((r) => [r.bucket, r.page_views]));
  const buckets = series.visits.map((r) => ({
    bucket: r.bucket,
    // `visits` is kept for dashboards written before v2. `sessions` is the same number, under its accurate name.
    visits: r.sessions,
    sessions: r.sessions,
    uniqueVisitors: r.unique_visitors,
    pageViews: viewsByBucket.get(r.bucket) || 0,
  }));

  const now = new Date();
  return send(res, 200, {
    range: { label: f.range.label, start: f.start.toISOString(), end: f.end.toISOString(), tzMinutes: f.range.tz },
    generatedAt: now.toISOString(),
    generatedAtDisplay: { utc: formatUtc(now), dhaka: formatDhaka(now) },
    summary: { ...summary, visits: summary.sessions },
    bots: {
      sessions: bots.sessions,
      uniqueClients: bots.uniqueClients,
      byClass: botRows.map((r) => ({ botClass: r.bot_class, botName: r.bot_name, sessions: r.sessions })),
    },
    series: { grain, buckets },
    breakdowns: groups,
    recent: recent.map((r) => ({
      visitorId: displayId(r.visitor_hash),
      startedAt: r.started_at,
      startedAtDisplay: { utc: formatUtc(r.started_at), dhaka: formatDhaka(r.started_at) },
      lastSeenAt: r.last_seen_at,
      landing: r.landing_path,
      location: [r.city, r.country].filter(Boolean).join(', ') || 'Unknown',
      device: r.device_category,
      deviceConfidence: r.device_confidence || 'unknown',
      browser: r.browser,
      os: r.os,
      osConfidence: r.os_confidence || 'unknown',
      source: r.traffic_source,
      sourceName: r.source_name || 'Unknown (before v2)',
      referrer: r.referrer_domain || 'Direct',
      pageViews: r.page_views,
      isBot: Boolean(r.is_bot),
      botClass: r.bot_class,
      botName: r.bot_name,
    })),
  });
}

function toVisitorRow(r) {
  return {
    id: displayId(r.visitor_hash),
    isBot: Boolean(r.is_bot),
    botClass: r.bot_class,
    botName: r.bot_name,
    ip: r.ip_truncated,
    country: r.country,
    city: r.city,
    region: r.region,
    location: [r.city, r.region, r.country].filter(Boolean).join(', ') || 'Unknown',
    device: r.device_category,
    deviceModel: r.device_model,
    deviceConfidence: r.device_confidence || 'unknown',
    browser: [r.browser, major(r.browser_version)].filter(Boolean).join(' ') || 'Unknown',
    os: [r.os, r.os_version].filter(Boolean).join(' ') || 'Unknown',
    osConfidence: r.os_confidence || 'unknown',
    screen: r.screen,
    viewport: r.viewport,
    referrer: r.referrer_domain || 'Direct',
    landing: r.landing_path,
    source: r.traffic_source,
    sourceName: r.source_name || 'Unknown (before v2)',
    utm: [r.utm_source, r.utm_medium, r.utm_campaign].filter(Boolean).join(' / '),
    startedAt: r.started_at,
    startedAtDisplay: { utc: formatUtc(r.started_at), dhaka: formatDhaka(r.started_at) },
    lastSeenAt: r.last_seen_at,
    durationSec: r.duration_sec,
    pageViews: r.page_views,
  };
}

async function visitors(req, res, f) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize, 10) || 25));
  const [rows, total] = await Promise.all([
    q.visitorRows({ ...f, limit: pageSize, offset: (page - 1) * pageSize }),
    q.visitorCount(f),
  ]);
  return send(res, 200, {
    rows: rows.map(toVisitorRow),
    total,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(total / pageSize)),
  });
}

async function exportCsv(req, res, f) {
  // One extra row tells us whether the export was cut at EXPORT_LIMIT. The header says so.
  const fetched = await q.visitorRows({ ...f, limit: EXPORT_LIMIT + 1, offset: 0 });
  const truncated = fetched.length > EXPORT_LIMIT;
  const rows = truncated ? fetched.slice(0, EXPORT_LIMIT) : fetched;
  const header = [
    'visitor_id', 'is_flagged_bot', 'bot_class', 'bot_name', 'ip_truncated', 'country', 'region', 'city', 'device', 'device_model', 'device_confidence',
    'browser', 'os', 'os_confidence', 'screen', 'viewport', 'referrer', 'landing_page', 'traffic_source',
    'source_name', 'utm', 'started_utc', 'started_dhaka', 'last_seen_utc', 'duration_seconds', 'page_views',
  ];
  const lines = [header.join(',')];
  for (const r of rows) {
    const v = toVisitorRow(r);
    lines.push([
      v.id, v.isBot, v.botClass, v.botName, v.ip, v.country, v.region, v.city, v.device, v.deviceModel, v.deviceConfidence,
      v.browser, v.os, v.osConfidence, v.screen, v.viewport, v.referrer, v.landing, v.source,
      v.sourceName, v.utm, v.startedAtDisplay.utc, v.startedAtDisplay.dhaka, formatUtc(v.lastSeenAt),
      v.durationSec, v.pageViews,
    ].map(csvCell).join(','));
  }
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="nexus-visitors-${stamp}.csv"`);
  res.setHeader('X-Export-Row-Limit', String(EXPORT_LIMIT));
  res.setHeader('X-Export-Truncated', truncated ? 'true' : 'false');
  return res.status(200).send(`﻿${lines.join('\r\n')}\r\n`);
}

async function clearData(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
  if (!isSameOriginRequest(req)) return send(res, 403, { error: 'Forbidden.' });
  const { confirm } = readBody(req);
  if (confirm !== CLEAR_PHRASE) return send(res, 400, { error: `Type "${CLEAR_PHRASE}" to confirm.` });
  await q.clearAllAnalytics();
  return send(res, 200, { ok: true });
}

// ---------- router ----------

const PROTECTED = new Set(['stats', 'visitors', 'export', 'clear']);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-Frame-Options', 'DENY');
  const action = String(req.query?.action || '');

  try {
    if (action === 'login') return await login(req, res);
    if (action === 'logout') return await logout(req, res);
    if (action === 'session') return await session(req, res);
    if (action === 'dashboard') return await dashboard(req, res);

    if (!PROTECTED.has(action)) return send(res, 404, { error: 'Not found.' });
    if (!(await currentAdmin(req))) return send(res, 401, { error: 'Not authenticated.' });
    if (action === 'clear') return await clearData(req, res);
    if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed.' });

    const f = filtersFrom(req.query);
    if (action === 'stats') return await stats(req, res, f);
    if (action === 'visitors') return await visitors(req, res, f);
    return await exportCsv(req, res, f);
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error('[nexus-intelligence] configuration error:', err.message);
      return send(res, 500, { error: 'Server is not configured. Check the environment variables.' });
    }
    console.error('[nexus-intelligence] admin error:', err?.message || err);
    return send(res, 500, { error: 'Something went wrong.' });
  }
}
