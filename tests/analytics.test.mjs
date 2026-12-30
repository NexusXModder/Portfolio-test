// Unit tests for pure server logic. Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SESSION_SECRET = 'test-session-secret-that-is-long-enough-123';
process.env.ADMIN_PASSCODE = 'correct horse battery staple';

const analytics = await import('../lib/analytics.js');
const security = await import('../lib/security.js');

test('login rate-limit policy is five failures then a ten-minute lock', () => {
  assert.equal(security.LOGIN_MAX_FAILURES, 5);
  assert.equal(security.LOGIN_WINDOW_MIN, 15);
  assert.equal(security.LOGIN_LOCK_MIN, 10);
});

const { verifyTurnstile } = await import('../lib/turnstile.js');

test('Turnstile accepts only a successful token for the exact hostname and login action', async () => {
  const fetchImpl = async (_url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.secret, 'test-secret');
    assert.equal(body.response, 'valid-token');
    return { ok: true, json: async () => ({ success: true, hostname: 'nexusmodder.is-a.dev', action: 'login' }) };
  };
  assert.equal(await verifyTurnstile({ token: 'valid-token', secret: 'test-secret', hostname: 'nexusmodder.is-a.dev', fetchImpl }), true);
});

test('Turnstile supports the contact action without weakening login action checks', async () => {
  const base = { token: 'contact-token', secret: 'secret', hostname: 'nexusmodder.is-a.dev', action: 'contact' };
  const fetchImpl = async () => ({
    ok: true,
    json: async () => ({ success: true, hostname: 'nexusmodder.is-a.dev', action: 'contact' }),
  });
  assert.equal(await verifyTurnstile({ ...base, fetchImpl }), true);
  assert.equal(await verifyTurnstile({ ...base, action: 'unknown', fetchImpl }), false);
});

test('Turnstile rejects invalid, expired, replayed, wrong-host and wrong-action tokens', async () => {
  const base = { token: 'token', secret: 'secret', hostname: 'nexusmodder.is-a.dev' };
  const response = (data) => async () => ({ ok: true, json: async () => data });
  assert.equal(await verifyTurnstile({ ...base, fetchImpl: response({ success: false, 'error-codes': ['timeout-or-duplicate'] }) }), false);
  assert.equal(await verifyTurnstile({ ...base, fetchImpl: response({ success: true, hostname: 'evil.example', action: 'login' }) }), false);
  assert.equal(await verifyTurnstile({ ...base, fetchImpl: response({ success: true, hostname: 'nexusmodder.is-a.dev', action: 'signup' }) }), false);
  assert.equal(await verifyTurnstile({ ...base, token: 'x'.repeat(2049), fetchImpl: response({ success: true, hostname: 'nexusmodder.is-a.dev', action: 'login' }) }), false);
  assert.equal(await verifyTurnstile({ ...base, secret: '', fetchImpl: response({ success: true, hostname: 'nexusmodder.is-a.dev', action: 'login' }) }), false);
});

const UA = {
  chromeDesktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36',
  safariIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  chromeAndroidPhone: 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.6668.70 Mobile Safari/537.36',
  firefoxMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.6; rv:130.0) Gecko/20100101 Firefox/130.0',
  edgeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36 Edg/129.0.2792.65',
  androidTablet: 'Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36',
  googlebot: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
};

test('user-agent parsing: desktop Chrome on Windows 10/11', () => {
  const p = analytics.parseUserAgent(UA.chromeDesktop);
  assert.equal(p.deviceCategory, 'Desktop');
  assert.equal(p.browser, 'Chrome');
  assert.equal(p.browserVersion, '129.0.0.0');
  assert.equal(p.os, 'Windows');
  assert.equal(p.osVersion, '10/11');
});

test('user-agent parsing: iPhone Safari is Mobile iOS', () => {
  const p = analytics.parseUserAgent(UA.safariIphone);
  assert.equal(p.deviceCategory, 'Mobile');
  assert.equal(p.browser, 'Safari');
  assert.equal(p.os, 'iOS');
  assert.equal(p.osVersion, '17.5');
  assert.equal(p.deviceModel, 'iPhone');
});

test('user-agent parsing: Android phone exposes model from UA', () => {
  const p = analytics.parseUserAgent(UA.chromeAndroidPhone);
  assert.equal(p.deviceCategory, 'Mobile');
  assert.equal(p.os, 'Android');
  assert.equal(p.osVersion, '14');
  assert.equal(p.deviceModel, 'SM-S911B');
});

test('user-agent parsing: Edge is detected before Chrome', () => {
  assert.equal(analytics.parseUserAgent(UA.edgeWin).browser, 'Edge');
});

test('user-agent parsing: Firefox on macOS', () => {
  const p = analytics.parseUserAgent(UA.firefoxMac);
  assert.equal(p.browser, 'Firefox');
  assert.equal(p.os, 'macOS');
  assert.equal(p.osVersion, '14.6');
});

test('user-agent parsing: Android without "Mobile" is a tablet', () => {
  assert.equal(analytics.parseUserAgent(UA.androidTablet).deviceCategory, 'Tablet');
});

test('bot detection excludes crawlers and empty agents', () => {
  assert.equal(analytics.isBot(UA.googlebot), true);
  assert.equal(analytics.isBot(''), true);
  assert.equal(analytics.isBot(UA.chromeDesktop), false);
});

test('IP truncation: IPv4 to /24, IPv6 to /48, full address never returned', () => {
  assert.equal(analytics.truncateIp('203.0.113.77'), '203.0.113.0/24');
  assert.equal(analytics.truncateIp('::ffff:198.51.100.9'), '198.51.100.0/24');
  assert.equal(analytics.truncateIp('2001:db8:85a3:1234:5678:8a2e:0370:7334'), '2001:db8:85a3::/48');
  assert.equal(analytics.truncateIp(undefined), 'unknown');
});

test('referrer: keeps origin and path, drops query string and www', () => {
  const r = analytics.safeReferrer('https://www.google.com/search?q=secret+term&hl=en');
  assert.equal(r.referrer, 'https://www.google.com/search');
  assert.equal(r.domain, 'google.com');
  assert.deepEqual(analytics.safeReferrer('javascript:alert(1)'), { referrer: null, domain: null });
  assert.deepEqual(analytics.safeReferrer('not a url'), { referrer: null, domain: null });
});

test('traffic source classification', () => {
  const ownHost = 'nexusmodder.is-a.dev';
  assert.equal(analytics.classifyTraffic({ domain: null, ownHost, utm: {} }), 'direct');
  assert.equal(analytics.classifyTraffic({ domain: 'google.com', ownHost, utm: {} }), 'search');
  assert.equal(analytics.classifyTraffic({ domain: 'www.bing.com', ownHost, utm: {} }), 'search');
  assert.equal(analytics.classifyTraffic({ domain: 't.me', ownHost, utm: {} }), 'social');
  assert.equal(analytics.classifyTraffic({ domain: 'github.com', ownHost, utm: {} }), 'social');
  assert.equal(analytics.classifyTraffic({ domain: 'example.org', ownHost, utm: {} }), 'referral');
  assert.equal(analytics.classifyTraffic({ domain: 'example.org', ownHost, utm: { medium: 'cpc' } }), 'paid');
  assert.equal(analytics.classifyTraffic({ domain: null, ownHost, utm: { medium: 'email' } }), 'email');
  assert.equal(analytics.classifyTraffic({ domain: null, ownHost, utm: { source: 'linkedin', campaign: 'spring' } }), 'campaign');
  assert.equal(analytics.classifyTraffic({ domain: 'nexusmodder.is-a.dev', ownHost, utm: {} }), 'direct');
});

test('payload validation accepts a well-formed pageview and rejects malformed ones', () => {
  const good = {
    kind: 'pageview',
    eventId: '4f3b1d2a-7c8e-4a9b-8c1d-2e3f4a5b6c7d',
    sessionId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
    visitorId: 'AbCdEfGhIjKlMnOp',
    path: '/projects?utm=x#about',
    screen: '1920x1080',
    viewport: '1280x720',
    pixelRatio: 2,
    touch: false,
    cpuCores: 8.4,
    utm: { source: 'telegram', medium: 'social' },
  };
  const n = analytics.normalizeTrackPayload(good);
  assert.ok(n);
  assert.equal(n.cpuCores, 8);
  assert.equal(n.utm.source, 'telegram');
  assert.equal(analytics.normalizeTrackPayload({ ...good, kind: 'drop table' }), null);
  assert.equal(analytics.normalizeTrackPayload({ ...good, sessionId: 'nope' }), null);
  assert.equal(analytics.normalizeTrackPayload({ ...good, visitorId: 'short' }), null);
  assert.equal(analytics.normalizeTrackPayload({ ...good, eventId: undefined }), null);
  assert.equal(analytics.normalizeTrackPayload({ ...good, path: 'no-leading-slash' }), null);
  assert.equal(analytics.normalizeTrackPayload({ ...good, screen: '1920x1080; DROP TABLE' }).screen, null);
  assert.equal(analytics.normalizeTrackPayload({ ...good, pixelRatio: 999 }).pixelRatio, null);
});

test('heartbeats and leave events do not need an eventId', () => {
  const n = analytics.normalizeTrackPayload({
    kind: 'heartbeat',
    sessionId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
    visitorId: 'AbCdEfGhIjKlMnOp',
    path: '/',
  });
  assert.ok(n);
  assert.equal(n.eventId, null);
});

test('control characters are stripped from user-supplied strings', () => {
  const n = analytics.normalizeTrackPayload({
    kind: 'pageview',
    eventId: '4f3b1d2a-7c8e-4a9b-8c1d-2e3f4a5b6c7d',
    sessionId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
    visitorId: 'AbCdEfGhIjKlMnOp',
    path: '/\u0000x',
    title: 'Hello\u0007World',
  });
  assert.equal(n.path, '/x');
  assert.equal(n.title, 'HelloWorld');
});

test('date ranges use the viewer timezone and cap the custom span', () => {
  const now = new Date('2026-10-31T15:00:00Z');
  // Dhaka is UTC+6: local day starts at 2026-10-30T18:00Z
  const today = analytics.resolveRange('today', '', '', 360, now);
  assert.equal(today.start.toISOString(), '2026-10-30T18:00:00.000Z');
  const seven = analytics.resolveRange('7d', '', '', 360, now);
  assert.equal(seven.start.toISOString(), '2026-10-24T18:00:00.000Z');
  const custom = analytics.resolveRange('custom', '2026-10-01', '2026-10-03', 0, now);
  assert.equal(custom.start.toISOString(), '2026-10-01T00:00:00.000Z');
  assert.equal(custom.end.toISOString(), '2026-10-04T00:00:00.000Z');
  // Invalid range falls back to 30 days rather than throwing.
  assert.ok(analytics.resolveRange('bogus', '', '', 0, now).start < now);
});

test('CSV cells are quoted and neutralise spreadsheet formulas', () => {
  assert.equal(analytics.csvCell('plain'), 'plain');
  assert.equal(analytics.csvCell('a,b'), '"a,b"');
  assert.equal(analytics.csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(analytics.csvCell('=HYPERLINK("http://evil")'), '"\'=HYPERLINK(""http://evil"")"');
  assert.equal(analytics.csvCell('+1'), "'+1");
  assert.equal(analytics.csvCell(null), '');
});

test('LIKE escaping protects % and _ in search terms', () => {
  assert.equal(analytics.escapeLike('50%_off\\'), '50\\%\\_off\\\\');
});

test('session duration is clamped to four hours and never negative', () => {
  assert.equal(analytics.durationSeconds('2026-10-31T10:00:00Z', '2026-10-31T10:05:00Z'), 300);
  assert.equal(analytics.durationSeconds('2026-10-31T10:05:00Z', '2026-10-31T10:00:00Z'), 0);
  assert.equal(analytics.durationSeconds('2026-10-31T00:00:00Z', '2026-10-31T20:00:00Z'), 14400);
});

test('signed session tokens verify, and tampering is rejected', () => {
  const token = security.newSessionToken();
  const signed = security.signSessionToken(token);
  assert.equal(security.verifySessionToken(signed), token);
  assert.equal(security.verifySessionToken(signed.replace(/.$/, (c) => (c === 'a' ? 'b' : 'a'))), null);
  assert.equal(security.verifySessionToken(`${token}.forged`), null);
  assert.equal(security.verifySessionToken(undefined), null);
  assert.equal(security.verifySessionToken('nodot'), null);
});

test('passcode check accepts only the exact passcode', () => {
  assert.equal(security.checkPasscode('correct horse battery staple'), true);
  assert.equal(security.checkPasscode('correct horse battery stapl'), false);
  assert.equal(security.checkPasscode(''), false);
});

test('passcode check fails closed when ADMIN_PASSCODE is missing or short', () => {
  const saved = process.env.ADMIN_PASSCODE;
  try {
    process.env.ADMIN_PASSCODE = 'short';
    assert.throws(() => security.checkPasscode('short'), /ADMIN_PASSCODE/);
    delete process.env.ADMIN_PASSCODE;
    assert.throws(() => security.checkPasscode('anything'), /ADMIN_PASSCODE/);
  } finally {
    process.env.ADMIN_PASSCODE = saved;
  }
});

test('session secret must be at least 32 characters', () => {
  const saved = process.env.SESSION_SECRET;
  try {
    process.env.SESSION_SECRET = 'too-short';
    assert.throws(() => security.getSessionSecret(), /SESSION_SECRET/);
  } finally {
    process.env.SESSION_SECRET = saved;
  }
});

test('cookies: __Host- prefix, HttpOnly, SameSite=Strict, Secure off localhost only', () => {
  const remote = { headers: { host: 'nexusmodder.is-a.dev' } };
  const local = { headers: { host: 'localhost:3000' } };
  const prod = security.buildAdminCookie(remote, 'v.sig', 600);
  assert.match(prod, /^__Host-nx_admin=v\.sig;/);
  assert.match(prod, /HttpOnly/);
  assert.match(prod, /SameSite=Strict/);
  assert.match(prod, /Secure/);
  assert.match(prod, /Path=\//);
  const dev = security.buildAdminCookie(local, 'v.sig', 600);
  assert.match(dev, /^nx_admin=v\.sig;/);
  assert.doesNotMatch(dev, /Secure/);
});

test('cookie parsing reads the admin cookie without throwing on junk', () => {
  const req = { headers: { cookie: '__Host-nx_admin=abc.def; other=%E0%A4%A; x' } };
  assert.equal(security.readAdminCookie(req), 'abc.def');
  assert.equal(security.readAdminCookie({ headers: {} }), null);
});

test('same-origin check allows matching Origin and blocks foreign origins', () => {
  const req = (origin) => ({ headers: { host: 'nexusmodder.is-a.dev', ...(origin ? { origin } : {}) } });
  assert.equal(security.isSameOriginRequest(req()), true);
  assert.equal(security.isSameOriginRequest(req('https://nexusmodder.is-a.dev')), true);
  assert.equal(security.isSameOriginRequest(req('https://evil.example')), false);
});

// ---------- client IP: spoofing, trusted hop, malformed input, privacy ----------

const ip = (headers, socket = {}) => security.getClientIp({ headers, socket });

test('spoofing: a client-supplied X-Forwarded-For prefix is ignored, the edge-appended hop wins', () => {
  // The client sends "6.6.6.6"; the edge appends the real visitor address after it.
  assert.equal(ip({ 'x-forwarded-for': '6.6.6.6, 203.0.113.9' }), '203.0.113.9');
  assert.equal(ip({ 'x-forwarded-for': '1.1.1.1, 8.8.8.8, 203.0.113.9' }), '203.0.113.9');
});

test('spoofing: when the trusted hop is internal, the client value is NOT used (no walking back)', () => {
  assert.equal(ip({ 'x-forwarded-for': '203.0.113.50, 10.0.0.2' }), 'unknown');
  assert.equal(ip({ 'x-forwarded-for': '203.0.113.50, 192.168.1.9' }), 'unknown');
});

test('a single hop (edge replaced the header) is used directly', () => {
  assert.equal(ip({ 'x-forwarded-for': '203.0.113.9' }), '203.0.113.9');
});

test('x-real-ip is used when X-Forwarded-For is missing, and rejected when internal', () => {
  assert.equal(ip({ 'x-real-ip': '198.51.100.7' }), '198.51.100.7');
  assert.equal(ip({ 'x-real-ip': '10.1.2.3' }), 'unknown');
});

test('missing headers give "unknown", never the function socket address (which would be a Vercel proxy IP)', () => {
  assert.equal(ip({}, { remoteAddress: '192.0.2.8' }), 'unknown');
  assert.equal(ip({}), 'unknown');
  assert.equal(analytics.truncateIp(ip({})), 'unknown');
});

test('malformed addresses are rejected rather than stored', () => {
  assert.equal(ip({ 'x-forwarded-for': 'not-an-ip' }), 'unknown');
  assert.equal(ip({ 'x-forwarded-for': '999.1.1.1' }), 'unknown');
  assert.equal(ip({ 'x-forwarded-for': '<script>' }), 'unknown');
  assert.equal(ip({ 'x-forwarded-for': '' }), 'unknown');
  assert.equal(ip({ 'x-forwarded-for': ',,,' }), 'unknown');
});

test('ports and brackets are removed before validation', () => {
  assert.equal(ip({ 'x-forwarded-for': '203.0.113.9:8080' }), '203.0.113.9');
  assert.equal(ip({ 'x-forwarded-for': '[2606:4700::1111]:443' }), '2606:4700::1111');
  assert.equal(ip({ 'x-forwarded-for': '::ffff:203.0.113.9' }), '203.0.113.9');
});

test('array-valued headers use the first element only (Node may give duplicates as an array)', () => {
  assert.equal(ip({ 'x-forwarded-for': ['203.0.113.9', '6.6.6.6'] }), '203.0.113.9');
});

test('public and private range classification', () => {
  for (const pub of ['8.8.8.8', '172.32.1.1', '203.0.113.9', '2606:4700::1111']) assert.equal(security.isPublicIp(pub), true, pub);
  for (const priv of ['10.1.1.1', '172.20.1.1', '192.168.1.1', '100.64.0.1', '127.0.0.1', '169.254.1.1', '224.0.0.1', '0.0.0.0', '::1', '::', 'fd00::1', 'fe80::1', 'ff02::1', '2001:db8::1', 'nonsense']) {
    assert.equal(security.isPublicIp(priv), false, priv);
  }
});

test('IPv4 truncation to /24 and IPv6 truncation to /48 (including compressed forms)', () => {
  assert.equal(analytics.truncateIp('203.0.113.9'), '203.0.113.0/24');
  assert.equal(analytics.truncateIp('::ffff:203.0.113.77'), '203.0.113.0/24');
  assert.equal(analytics.truncateIp('2606:4700:4700::1111'), '2606:4700:4700::/48');
  assert.equal(analytics.truncateIp('2606:4700::1111'), '2606:4700:0::/48');
  assert.equal(analytics.truncateIp('2001:db8:85a3:1234:5678:8a2e:0370:7334'), '2001:db8:85a3::/48');
});

test('truncation never returns a full address and never invents one for invalid input', () => {
  for (const bad of ['hello', '1.2.3', '999.1.1.1', ':::', '1:2:3:4:5:6:7:8:9', '2606::1::2', '', 'unknown']) {
    assert.equal(analytics.truncateIp(bad), 'unknown', JSON.stringify(bad));
  }
  const out = analytics.truncateIp('203.0.113.9');
  assert.doesNotMatch(out, /\.9$/);
});

// ---------- v2: bots, sources, confidence, time display ----------

test('bot classes: search engines, previews, monitors, HTTP clients, automation, empty UA', () => {
  assert.deepEqual(analytics.classifyBot(UA.googlebot), { isBot: true, botClass: 'search_engine', botName: 'Googlebot' });
  assert.equal(analytics.classifyBot('facebookexternalhit/1.1').botClass, 'social_preview');
  assert.equal(analytics.classifyBot('Mozilla/5.0 (compatible; UptimeRobot/2.0)').botClass, 'monitor');
  assert.equal(analytics.classifyBot('curl/8.4.0').botClass, 'http_client');
  assert.equal(analytics.classifyBot('Mozilla/5.0 HeadlessChrome/129.0.0.0 Safari/537.36').botClass, 'automation');
  assert.equal(analytics.classifyBot('').botClass, 'unknown');
  const human = analytics.classifyBot(UA.chromeDesktop);
  assert.deepEqual(human, { isBot: false, botClass: null, botName: null });
});

test('source names: UTM wins, in-app browsers are named, known referrers are named, unknown domains keep their name', () => {
  const ownHost = 'nexusmodder.is-a.dev';
  assert.equal(analytics.sourceName({ domain: 'google.com', utm: { source: 'newsletter' }, ownHost }), 'newsletter');
  assert.equal(analytics.sourceName({ domain: 'www.google.com', utm: {}, ownHost }), 'Google');
  assert.equal(analytics.sourceName({ domain: 'duckduckgo.com', utm: {}, ownHost }), 'DuckDuckGo');
  assert.equal(analytics.sourceName({ domain: 'l.instagram.com', utm: {}, ownHost }), 'Instagram');
  assert.equal(analytics.sourceName({ domain: null, utm: {}, userAgent: 'Mozilla/5.0 ... Instagram 300.0.0', ownHost }), 'Instagram');
  assert.equal(analytics.sourceName({ domain: null, utm: {}, userAgent: 'Mozilla/5.0 [FBAN/FBIOS;FBAV/400]', ownHost }), 'Facebook');
  assert.equal(analytics.sourceName({ domain: null, utm: {}, userAgent: UA.chromeDesktop, ownHost }), 'Direct');
  assert.equal(analytics.sourceName({ domain: ownHost, utm: {}, ownHost }), 'Direct');
  assert.equal(analytics.sourceName({ domain: 'example.org', utm: {}, ownHost }), 'example.org');
  // A real search referrer keeps its own name even when the UA is an in-app browser.
  assert.equal(analytics.sourceName({ domain: 'google.com', utm: {}, userAgent: 'Instagram 300', ownHost }), 'Google');
});

test('Android app referrers become named sources instead of Direct', () => {
  const r = analytics.safeReferrer('android-app://com.instagram.android/');
  assert.equal(r.domain, 'com.instagram.android');
  assert.equal(analytics.sourceName({ domain: r.domain, utm: {}, ownHost: 'x.dev' }), 'Instagram');
  assert.equal(analytics.classifyTraffic({ domain: r.domain, ownHost: 'x.dev', utm: {} }), 'social');
  // Package names match exactly. 'google.' must not catch the YouTube app.
  assert.equal(analytics.sourceName({ domain: 'com.google.android.youtube', utm: {}, ownHost: 'x.dev' }), 'YouTube');
  assert.equal(analytics.classifyTraffic({ domain: 'com.google.android.youtube', ownHost: 'x.dev', utm: {} }), 'social');
  assert.equal(analytics.classifyTraffic({ domain: 'com.google.android.googlequicksearchbox', ownHost: 'x.dev', utm: {} }), 'search');
});

test('in-app browser with no referrer is classified as social, not direct', () => {
  assert.equal(analytics.classifyTraffic({ domain: null, ownHost: 'x.dev', utm: {}, userAgent: 'Telegram-Android/10' }), 'social');
  assert.equal(analytics.classifyTraffic({ domain: null, ownHost: 'x.dev', utm: {}, userAgent: UA.chromeDesktop }), 'direct');
});

test('device and OS detection confidence: high with Client Hints, medium from UA, low otherwise', () => {
  assert.deepEqual(analytics.detectionConfidence(UA.chromeAndroidPhone, { platformVersion: '14.0.0', model: 'SM-S911B' }, 'Android'),
    { deviceConfidence: 'high', osConfidence: 'high' });
  assert.deepEqual(analytics.detectionConfidence(UA.chromeDesktop, {}, 'Windows'),
    { deviceConfidence: 'medium', osConfidence: 'medium' });
  assert.deepEqual(analytics.detectionConfidence('SomeUnknownClient/1.0', {}, 'Other'),
    { deviceConfidence: 'low', osConfidence: 'low' });
});

test('time display: UTC and Asia/Dhaka (UTC+6, no DST) for the same instant', () => {
  assert.equal(analytics.formatUtc('2026-11-07T15:30:00Z'), '2026-11-07 15:30');
  assert.equal(analytics.formatDhaka('2026-11-07T15:30:00Z'), '2026-11-07 21:30');
  // Crosses midnight: 20:00 UTC on the 7th is 02:00 Dhaka on the 8th.
  assert.equal(analytics.formatDhaka('2026-11-07T20:00:00Z'), '2026-11-08 02:00');
  assert.equal(analytics.formatDhaka('not a date'), '');
  assert.equal(analytics.formatUtc(null), '');
});


test('client IP prefers Vercel-sanitized header over spoofable forwarded values', () => {
  assert.equal(security.getClientIp({ headers: {
    'x-vercel-forwarded-for': '198.51.100.24',
    'x-forwarded-for': '203.0.113.99',
    'x-real-ip': '203.0.113.88',
  }}), '198.51.100.24');
});

test('client IP falls back to Vercel-sanitized X-Forwarded-For and rejects invalid/private values', () => {
  assert.equal(security.getClientIp({ headers: { 'x-forwarded-for': '198.51.100.25' }}), '198.51.100.25');
  assert.equal(security.getClientIp({ headers: { 'x-forwarded-for': '10.0.0.8' }}), 'unknown');
  assert.equal(security.getClientIp({ headers: { 'x-forwarded-for': 'not-an-ip' }}), 'unknown');
  assert.equal(security.getClientIp({ headers: { 'x-real-ip': '198.51.100.26' }}), 'unknown');
});
