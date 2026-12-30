// Pure helpers for analytics: user-agent parsing, IP truncation, traffic-source
// classification, payload validation, date ranges and CSV escaping. No I/O here,
// so everything in this file is unit-testable.

export const LIVE_WINDOW_SEC = 150;        // a visitor is "live" if seen in the last 2.5 min
export const HEARTBEAT_INTERVAL_MS = 60000; // client heartbeat cadence (keeps DB compute cheap)
export const MAX_SESSION_DURATION_SEC = 4 * 60 * 60;

// Bot classes, checked in order. The first match wins, so specific names come before generic words.
const BOT_RULES = [
  ['search_engine', /(Googlebot|bingbot|DuckDuckBot|YandexBot|Baiduspider|Applebot|Slurp|SeznamBot|PetalBot)/i],
  ['social_preview', /(facebookexternalhit|Facebot|Twitterbot|LinkedInBot|Slackbot|TelegramBot|WhatsApp|Discordbot|Pinterestbot|Embedly)/i],
  ['monitor', /(UptimeRobot|Pingdom|Site24x7|GTmetrix|Lighthouse|PageSpeed|StatusCake|uptime|monitor|preview)/i],
  ['http_client', /(curl|wget|python-requests|python-urllib|okhttp|go-http-client|axios|node-fetch|Java\/|libwww|Apache-HttpClient|Postman)/i],
  ['automation', /(HeadlessChrome|headless|PhantomJS|Selenium|Puppeteer|Playwright|scrapy)/i],
  ['unknown', /(bot|crawl|spider)/i],
];

// Returns { isBot, botClass, botName }. An empty User-Agent is a bot (real browsers always send one).
export function classifyBot(ua) {
  if (!ua) return { isBot: true, botClass: 'unknown', botName: null };
  for (const [botClass, re] of BOT_RULES) {
    const m = ua.match(re);
    if (m) return { isBot: true, botClass, botName: m[0].slice(0, 40) };
  }
  return { isBot: false, botClass: null, botName: null };
}

export function isBot(ua) {
  return classifyBot(ua).isBot;
}

// Instagram, Facebook and Telegram in-app browsers identify themselves in the User-Agent.
// They often send no Referer, so this check is needed before the referrer rules.
const IN_APP_RULES = [
  ['Instagram', /Instagram/i],
  ['Facebook', /FBAN|FBAV|FB_IAB/],
  ['Telegram', /Telegram/i],
  ['WhatsApp', /WhatsApp/i],
  ['LinkedIn', /LinkedInApp/i],
];

// Confidence of device and OS detection:
//   high   = the browser sent Client Hints (exact platform version or model),
//   medium = the User-Agent names a known platform,
//   low    = nothing recognisable.
export function detectionConfidence(ua, hints = {}, os = 'Other') {
  const hasHints = Boolean(hints.platformVersion || hints.model);
  const device = /iPhone|iPad|iPod|Android|Windows NT|Macintosh|Mac OS X|CrOS|Linux/.test(ua || '');
  return {
    deviceConfidence: hasHints ? 'high' : device ? 'medium' : 'low',
    osConfidence: hints.platformVersion ? 'high' : os !== 'Other' ? 'medium' : 'low',
  };
}

const WINDOWS_VERSIONS = { '10.0': '10/11', '6.3': '8.1', '6.2': '8', '6.1': '7' };

// `hints` are the optional Client Hints sent by analytics.js: { platformVersion, model }.
// They are more accurate than the User-Agent, which browsers freeze (Android "10", model "K").
export function parseUserAgent(ua = '', hints = {}) {
  const out = {
    deviceCategory: 'Desktop',
    deviceModel: null,
    browser: 'Other',
    browserVersion: null,
    os: 'Other',
    osVersion: null,
  };
  let m;

  if ((m = ua.match(/Windows NT (\d+\.\d+)/))) {
    out.os = 'Windows';
    out.osVersion = WINDOWS_VERSIONS[m[1]] || m[1];
  } else if ((m = ua.match(/Android (\d+(?:\.\d+)*)/))) {
    out.os = 'Android';
    out.osVersion = m[1];
    if (typeof hints.platformVersion === 'string' && /^\d+(\.\d+){0,2}$/.test(hints.platformVersion)) {
      out.osVersion = hints.platformVersion;
    }
  } else if (/iPhone|iPad|iPod/.test(ua)) {
    out.os = /iPad/.test(ua) ? 'iPadOS' : 'iOS';
    const v = ua.match(/OS (\d+(?:[_.]\d+)*)/);
    out.osVersion = v ? v[1].replace(/_/g, '.') : null;
  } else if ((m = ua.match(/Mac OS X (\d+(?:[_.]\d+)*)/))) {
    out.os = 'macOS';
    out.osVersion = m[1].replace(/_/g, '.');
  } else if (/CrOS/.test(ua)) {
    out.os = 'ChromeOS';
  } else if (/Linux/.test(ua)) {
    out.os = 'Linux';
  }

  const browsers = [
    ['Edge', /Edg(?:e|A|iOS)?\/(\d+(?:\.\d+)*)/],
    ['Opera', /(?:OPR|Opera)\/(\d+(?:\.\d+)*)/],
    ['Samsung Internet', /SamsungBrowser\/(\d+(?:\.\d+)*)/],
    ['Firefox', /(?:Firefox|FxiOS)\/(\d+(?:\.\d+)*)/],
    ['Chrome', /(?:Chrome|CriOS)\/(\d+(?:\.\d+)*)/],
    ['Safari', /Version\/(\d+(?:\.\d+)*).*Safari/],
  ];
  for (const [name, re] of browsers) {
    const b = ua.match(re);
    if (b) {
      out.browser = name;
      out.browserVersion = b[1];
      break;
    }
  }

  const tablet = /iPad|Tablet|PlayBook|Silk/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua));
  const mobile = /Mobi|iPhone|iPod/.test(ua);
  out.deviceCategory = tablet ? 'Tablet' : mobile ? 'Mobile' : 'Desktop';

  const model = ua.match(/Android[^;]*;\s*([^;)]+?)\s*(?:Build\/|\))/);
  if (model && !/^(linux|u|wv|k)$/i.test(model[1])) out.deviceModel = model[1].slice(0, 60);
  if (typeof hints.model === 'string' && hints.model && hints.model !== 'K') out.deviceModel = hints.model.slice(0, 60);
  if (/iPhone/.test(ua)) out.deviceModel = 'iPhone';

  return out;
}

// Expands an IPv6 address written with '::' into its eight hextets. Returns null when malformed.
function ipv6Groups(addr) {
  const parts = addr.split('::');
  if (parts.length > 2) return null;
  const head = parts[0] ? parts[0].split(':') : [];
  if (parts.length === 1) return head.length === 8 ? head : null;
  const tail = parts[1] ? parts[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (missing < 1) return null;
  return [...head, ...Array(missing).fill('0'), ...tail];
}

// IPv4 -> a.b.c.0/24, IPv6 -> the first 48 bits (e.g. 2001:db8:85a3::/48).
// Full addresses are never stored. Anything that is not a valid address becomes 'unknown'.
export function truncateIp(ip) {
  if (!ip || ip === 'unknown') return 'unknown';
  let addr = String(ip).trim();
  if (addr.startsWith('[') && addr.includes(']')) addr = addr.slice(1, addr.indexOf(']'));
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(addr)) addr = addr.slice(0, addr.lastIndexOf(':'));
  if (addr.toLowerCase().startsWith('::ffff:')) addr = addr.slice(7);

  const v4 = addr.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4 && v4.slice(1).every((o) => Number(o) <= 255)) return `${v4[1]}.${v4[2]}.${v4[3]}.0/24`;

  if (addr.includes(':') && !addr.includes('.')) {
    const groups = ipv6Groups(addr.toLowerCase());
    if (groups && groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) {
      return `${groups.slice(0, 3).map((g) => parseInt(g, 16).toString(16)).join(':')}::/48`;
    }
  }
  return 'unknown';
}

const SEARCH_HOSTS = ['google.', 'bing.com', 'duckduckgo.com', 'yahoo.', 'baidu.com', 'yandex.', 'ecosia.org', 'startpage.com', 'qwant.com', 'search.brave.com', 'com.google.android.googlequicksearchbox'];
const SOCIAL_HOSTS = ['facebook.com', 'instagram.com', 't.me', 'telegram.org', 'twitter.com', 'x.com', 't.co', 'linkedin.com', 'reddit.com', 'youtube.com', 'tiktok.com', 'whatsapp.com', 'wa.me', 'pinterest.com', 'threads.net', 'github.com', 'com.instagram.android', 'com.facebook.katana', 'com.facebook.orca', 'org.telegram.messenger', 'com.whatsapp', 'com.linkedin.android', 'com.twitter.android', 'com.reddit.frontpage', 'com.zhiliaoapp.musically', 'com.google.android.youtube'];

// Android package names (com.google.android.youtube) must match exactly. Otherwise the 'google.'
// suffix rule would classify the YouTube app as Google search.
function hostMatches(host, list) {
  if (/^(com|org)\./.test(host)) return list.includes(host);
  return list.some((h) => (h.endsWith('.') ? host.includes(`.${h}`) || host.startsWith(h) : host === h || host.endsWith(`.${h}`)));
}

// Android apps send android-app://<package>/ as the referrer. The package name is kept as the
// domain (e.g. com.instagram.android) so it can be named, but the URL itself is not stored.
export function safeReferrer(raw) {
  if (!raw) return { referrer: null, domain: null };
  try {
    const u = new URL(raw);
    if (u.protocol === 'android-app:') {
      const pkg = u.hostname.toLowerCase();
      return pkg ? { referrer: `android-app://${pkg}`.slice(0, 300), domain: pkg } : { referrer: null, domain: null };
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return { referrer: null, domain: null };
    const domain = u.hostname.replace(/^www\./, '');
    return { referrer: `${u.origin}${u.pathname}`.slice(0, 300), domain };
  } catch {
    return { referrer: null, domain: null };
  }
}

// Human-readable names for known referrers. Keys are host suffixes or Android package names.
const SOURCE_NAMES = [
  ['google.', 'Google'], ['bing.com', 'Bing'], ['duckduckgo.com', 'DuckDuckGo'], ['yahoo.', 'Yahoo'],
  ['baidu.com', 'Baidu'], ['yandex.', 'Yandex'], ['ecosia.org', 'Ecosia'], ['startpage.com', 'Startpage'],
  ['qwant.com', 'Qwant'], ['search.brave.com', 'Brave Search'],
  ['instagram.com', 'Instagram'], ['facebook.com', 'Facebook'], ['fb.com', 'Facebook'], ['fb.me', 'Facebook'],
  ['t.me', 'Telegram'], ['telegram.org', 'Telegram'], ['telegram.me', 'Telegram'],
  ['twitter.com', 'X'], ['x.com', 'X'], ['t.co', 'X'],
  ['linkedin.com', 'LinkedIn'], ['lnkd.in', 'LinkedIn'], ['reddit.com', 'Reddit'],
  ['youtube.com', 'YouTube'], ['youtu.be', 'YouTube'], ['tiktok.com', 'TikTok'],
  ['whatsapp.com', 'WhatsApp'], ['wa.me', 'WhatsApp'], ['pinterest.', 'Pinterest'], ['threads.net', 'Threads'],
  ['github.com', 'GitHub'], ['com.google.android.googlequicksearchbox', 'Google'],
  ['com.instagram.android', 'Instagram'], ['com.facebook.katana', 'Facebook'], ['com.facebook.orca', 'Messenger'],
  ['org.telegram.messenger', 'Telegram'], ['com.whatsapp', 'WhatsApp'],
  ['com.linkedin.android', 'LinkedIn'], ['com.twitter.android', 'X'], ['com.reddit.frontpage', 'Reddit'],
  ['com.google.android.youtube', 'YouTube'], ['com.zhiliaoapp.musically', 'TikTok'],
];

const DIRECT = 'Direct';

// Name shown in the dashboard: UTM source first, then the in-app browser, then the referrer's known name.
export function sourceName({ domain, utm = {}, userAgent = '', ownHost = '' }) {
  if (utm.source) return utm.source.slice(0, 60);
  // An in-app browser label applies only when no real referrer is known. A search referrer keeps its own name.
  for (const [name, re] of IN_APP_RULES) {
    if (re.test(userAgent) && (!domain || domain === ownHost || hostMatches(domain, SOCIAL_HOSTS))) {
      return name;
    }
  }
  if (!domain || domain === ownHost) return DIRECT;
  for (const [suffix, name] of SOURCE_NAMES) {
    if (hostMatches(domain, [suffix])) return name;
  }
  return domain.slice(0, 60);
}

// The in-app browser that produced this User-Agent (Instagram, Facebook, Telegram...), or null.
export function inAppBrowser(userAgent = '') {
  for (const [name, re] of IN_APP_RULES) if (re.test(userAgent)) return name;
  return null;
}

export function classifyTraffic({ domain, ownHost, utm, userAgent = '' }) {
  const medium = (utm.medium || '').toLowerCase();
  if (/^(cpc|ppc|paid|paidsocial|paid-social|display|banner)$/.test(medium)) return 'paid';
  if (/^(email|e-mail|newsletter)$/.test(medium)) return 'email';
  if (utm.source || utm.campaign || medium) return 'campaign';
  if (!domain || domain === ownHost) return inAppBrowser(userAgent) ? 'social' : 'direct';
  if (hostMatches(domain, SEARCH_HOSTS)) return 'search';
  if (hostMatches(domain, SOCIAL_HOSTS)) return 'social';
  return 'referral';
}

function clean(value, max) {
  if (typeof value !== 'string') return null;
  const s = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
  return s || null;
}

// Drops the query string but keeps the #section hash: '/?utm=x#about' -> '/#about'.
export function stripQuery(path) {
  return path.replace(/\?[^#]*/, '');
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VISITOR_RE = /^[A-Za-z0-9_-]{16,64}$/;

export function isUuid(v) {
  return typeof v === 'string' && UUID_RE.test(v);
}

// Validates and normalises the body of POST /api/track. Returns null for anything
// malformed. The client's clock is ignored; the server stamps all times.
export function normalizeTrackPayload(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = raw.kind;
  if (!['pageview', 'heartbeat', 'leave'].includes(kind)) return null;
  if (!isUuid(raw.sessionId)) return null;
  if (typeof raw.visitorId !== 'string' || !VISITOR_RE.test(raw.visitorId)) return null;
  if (kind === 'pageview' && !isUuid(raw.eventId)) return null;

  const path = clean(raw.path, 300);
  if (!path || !path.startsWith('/')) return null;

  const utm = raw.utm && typeof raw.utm === 'object' ? raw.utm : {};
  const num = (v, min, max) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
  const screenRe = /^\d{1,5}x\d{1,5}$/;

  return {
    kind,
    eventId: kind === 'pageview' ? raw.eventId : null,
    sessionId: raw.sessionId,
    visitorId: raw.visitorId,
    path: stripQuery(path),
    title: clean(raw.title, 200),
    referrer: clean(raw.referrer, 500),
    utm: {
      source: clean(utm.source, 100),
      medium: clean(utm.medium, 100),
      campaign: clean(utm.campaign, 100),
      term: clean(utm.term, 100),
      content: clean(utm.content, 100),
    },
    screen: typeof raw.screen === 'string' && screenRe.test(raw.screen) ? raw.screen : null,
    viewport: typeof raw.viewport === 'string' && screenRe.test(raw.viewport) ? raw.viewport : null,
    pixelRatio: num(raw.pixelRatio, 0.5, 5),
    touch: typeof raw.touch === 'boolean' ? raw.touch : null,
    cpuCores: num(raw.cpuCores, 1, 512) === null ? null : Math.round(raw.cpuCores),
    language: clean(raw.language, 35),
    timezone: clean(raw.timezone, 64),
    connectionType: clean(raw.connectionType, 20),
    uaModel: clean(raw.uaModel, 60),
    uaPlatformVersion: clean(raw.uaPlatformVersion, 30),
    uaMobile: typeof raw.uaMobile === 'boolean' ? raw.uaMobile : null,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const PRESETS = { today: 0, '7d': 7, '30d': 30, '90d': 90, all: null };

function localMidnightUtc(instant, tzMinutes) {
  const local = new Date(instant.getTime() + tzMinutes * 60000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - tzMinutes * 60000);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Ranges are computed in the viewer's local day (tz = minutes east of UTC, sent by the dashboard).
export function resolveRange(range, from, to, tzMinutes = 0, now = new Date()) {
  const tz = Number.isFinite(tzMinutes) ? Math.max(-840, Math.min(840, Math.round(tzMinutes))) : 0;
  const end = new Date(now.getTime() + 60000);
  if (range === 'custom' && DATE_RE.test(from || '') && DATE_RE.test(to || '')) {
    const start = new Date(Date.parse(`${from}T00:00:00Z`) - tz * 60000);
    const endDay = new Date(Date.parse(`${to}T00:00:00Z`) - tz * 60000 + DAY_MS);
    if (!Number.isNaN(start.getTime()) && endDay > start) {
      return { label: `${from} → ${to}`, start, end: endDay, tz };
    }
  }
  const key = Object.prototype.hasOwnProperty.call(PRESETS, range) ? range : '30d';
  const days = PRESETS[key];
  const start = days === null ? new Date('2000-01-01T00:00:00Z') : days === 0 ? localMidnightUtc(now, tz) : new Date(localMidnightUtc(now, tz).getTime() - (days - 1) * DAY_MS);
  return { label: key, start, end, tz };
}

export function csvCell(value) {
  if (value === null || value === undefined) return '';
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // neutralise spreadsheet formula injection
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function escapeLike(term) {
  return term.replace(/[\\%_]/g, (m) => `\\${m}`);
}

export function durationSeconds(startIso, endIso) {
  const d = (Date.parse(endIso) - Date.parse(startIso)) / 1000;
  return Math.max(0, Math.min(MAX_SESSION_DURATION_SEC, Math.round(d)));
}

// Time display. Everything is stored as timestamptz (UTC). Dhaka is UTC+06:00 with no daylight saving.
export const DISPLAY_TZ = 'Asia/Dhaka';
const stampFmt = (timeZone) => new Intl.DateTimeFormat('en-GB', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

// '2026-11-07 15:30' in UTC, or in Asia/Dhaka. Returns '' for a missing or invalid instant.
export function formatInZone(value, timeZone) {
  if (value === null || value === undefined || value === '') return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const parts = Object.fromEntries(stampFmt(timeZone).formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

export function formatUtc(value) {
  return formatInZone(value, 'UTC');
}

export function formatDhaka(value) {
  return formatInZone(value, DISPLAY_TZ);
}
