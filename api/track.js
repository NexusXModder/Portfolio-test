// POST /api/track: receives one analytics event from analytics.js.
// Always answers 204 for valid-but-ignored traffic so the visitor's page is never affected.
//
// Order of checks:
//   1. method, same-origin (Origin must match Host when present)
//   2. Global Privacy Control / Do Not Track: nothing is stored
//   3. owner's browser (valid signed admin cookie): nothing is stored (self-traffic exclusion)
//   4. bots: stored as separate sessions with is_bot = true, so they are counted but never mixed into visitor stats
//   5. humans: stored as before
import { hmac, getClientIp, isOwnerRequest, isSameOriginRequest } from '../lib/security.js';
import {
  classifyBot,
  classifyTraffic,
  detectionConfidence,
  normalizeTrackPayload,
  parseUserAgent,
  safeReferrer,
  sourceName,
  truncateIp,
} from '../lib/analytics.js';
import * as q from '../lib/queries.js';

const MAX_BODY_CHARS = 8 * 1024;

function readBody(req) {
  const body = req.body;
  if (body && typeof body === 'object' && !Buffer.isBuffer(body)) {
    return JSON.stringify(body).length > MAX_BODY_CHARS ? null : body;
  }
  const text = typeof body === 'string' ? body : Buffer.isBuffer(body) ? body.toString('utf8') : '';
  if (text.length > MAX_BODY_CHARS) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function header(req, name) {
  const v = req.headers[name];
  return typeof v === 'string' ? v : null;
}

function decodeGeo(value) {
  if (!value) return null;
  try {
    return decodeURIComponent(value).slice(0, 100);
  } catch {
    return value.slice(0, 100);
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).end();
  }

  // Cross-site requests are refused. Same-origin browser requests always carry a matching Origin.
  if (!isSameOriginRequest(req)) return res.status(403).end();

  if (header(req, 'sec-gpc') === '1' || header(req, 'dnt') === '1') return res.status(204).end();

  const userAgent = header(req, 'user-agent') || '';

  try {
    // The owner's own browser is never recorded. Only a valid, signed admin cookie qualifies.
    if (isOwnerRequest(req)) return res.status(204).end();

    const body = readBody(req);
    if (body === null) return res.status(413).json({ error: 'Payload too large or not JSON.' });
    const data = normalizeTrackPayload(body);
    if (!data) return res.status(400).json({ error: 'Invalid payload.' });

    const bot = classifyBot(userAgent);
    const ua = parseUserAgent(userAgent, { platformVersion: data.uaPlatformVersion, model: data.uaModel });
    if (data.uaMobile === true && ua.deviceCategory === 'Desktop') ua.deviceCategory = 'Mobile';
    const confidence = detectionConfidence(
      userAgent,
      { platformVersion: data.uaPlatformVersion, model: data.uaModel },
      ua.os
    );

    const ownHost = (header(req, 'x-forwarded-host') || header(req, 'host') || '')
      .split(',')[0].split(':')[0].replace(/^www\./, '');
    const { referrer, domain } = safeReferrer(data.referrer);
    const utm = data.utm;
    const path = data.path;
    const visitorHash = hmac('visitor', data.visitorId);

    await q.upsertVisitor(visitorHash);
    const isNewVisit = await q.upsertSession({
      id: data.sessionId,
      visitorHash,
      landingPath: path,
      referrer,
      referrerDomain: domain,
      trafficSource: classifyTraffic({ domain, ownHost, utm, userAgent }),
      sourceName: sourceName({ domain, utm, userAgent, ownHost }),
      utm,
      isBot: bot.isBot,
      botClass: bot.botClass,
      botName: bot.botName,
      // Geo comes from Vercel's edge headers: country, region and city only. No coordinates.
      country: header(req, 'x-vercel-ip-country'),
      region: header(req, 'x-vercel-ip-country-region'),
      city: decodeGeo(header(req, 'x-vercel-ip-city')),
      ipTruncated: truncateIp(getClientIp(req)),
      deviceCategory: ua.deviceCategory,
      deviceModel: ua.deviceModel,
      deviceConfidence: confidence.deviceConfidence,
      osConfidence: confidence.osConfidence,
      browser: ua.browser,
      browserVersion: ua.browserVersion,
      os: ua.os,
      osVersion: ua.osVersion,
      userAgent: userAgent.slice(0, 300),
      screen: data.screen,
      viewport: data.viewport,
      pixelRatio: data.pixelRatio,
      touch: data.touch,
      cpuCores: data.cpuCores,
      language: data.language,
      timezone: data.timezone,
      connectionType: data.connectionType,
    });

    if (!bot.isBot) {
      if (isNewVisit) await q.incrementVisitCount(visitorHash);
      // Heartbeat and leave only refresh last_seen_at, which upsertSession already did.
      if (data.kind === 'pageview') {
        await q.insertPageView({ eventId: data.eventId, sessionId: data.sessionId, path, title: data.title });
      }
    }
    return res.status(204).end();
  } catch (err) {
    // Log for the owner (Vercel function logs) but keep the visitor's page silent.
    console.error('[nexus-intelligence] track failed:', err?.message || err);
    return res.status(204).end();
  }
}
