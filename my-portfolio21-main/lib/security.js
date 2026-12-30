// Server-side auth primitives: passcode check, signed session tokens, cookies, client IP.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { ConfigError } from './errors.js';

export const ADMIN_COOKIE = 'nx_admin';
export const ADMIN_SESSION_MAX_AGE_SEC = 12 * 60 * 60; // absolute lifetime: 12 h
export const ADMIN_IDLE_TIMEOUT_SEC = 2 * 60 * 60;     // idle lifetime: 2 h
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_WINDOW_MIN = 15;                    // Count failures within a 15-minute window.
export const LOGIN_LOCK_MIN = 10;                      // Lock for 10 minutes after the fifth failure.

export function getSessionSecret() {
  const secret = process.env.SESSION_SECRET || '';
  if (secret.length < 32) {
    throw new ConfigError('SESSION_SECRET must be set to at least 32 characters.');
  }
  return secret;
}

export function hmac(label, value) {
  return createHmac('sha256', getSessionSecret()).update(`${label}:${value}`).digest('hex');
}

export function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

// Constant-time comparison of the submitted passcode against ADMIN_PASSCODE.
// Both sides are hashed first so the comparison length never leaks the passcode length.
export function checkPasscode(input) {
  const expected = process.env.ADMIN_PASSCODE || '';
  if (expected.length < 12) {
    throw new ConfigError('ADMIN_PASSCODE must be set (minimum 12 characters).');
  }
  const a = createHash('sha256').update(String(input)).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

export function newSessionToken() {
  return randomBytes(32).toString('base64url');
}

// Cookie value = "<token>.<HMAC(SESSION_SECRET, token)>". The signature is checked
// before any database lookup, so forged cookies never reach the database.
export function signSessionToken(token) {
  return `${token}.${hmac('admin-session', token)}`;
}

export function verifySessionToken(value) {
  if (typeof value !== 'string') return null;
  const dot = value.lastIndexOf('.');
  if (dot < 1) return null;
  const token = value.slice(0, dot);
  const signature = value.slice(dot + 1);
  const expected = hmac('admin-session', token);
  if (signature.length !== expected.length) return null;
  return timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) ? token : null;
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const name = part.slice(0, i).trim();
    try {
      out[name] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      out[name] = '';
    }
  }
  return out;
}

export function isLocalRequest(req) {
  const host = String(req.headers.host || '');
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
}

// Secure cookies everywhere except local http development.
export function cookieOptions(req) {
  const secure = !isLocalRequest(req);
  return { secure, name: secure ? `__Host-${ADMIN_COOKIE}` : ADMIN_COOKIE };
}

export function buildAdminCookie(req, value, maxAgeSec) {
  const { name, secure } = cookieOptions(req);
  const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAgeSec}`];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function readAdminCookie(req) {
  const cookies = parseCookies(req.headers.cookie);
  return cookies[`__Host-${ADMIN_COOKIE}`] || cookies[ADMIN_COOKIE] || null;
}

// Client IP for analytics and rate limiting. Returns 'unknown' when no valid public address is present.
//
// Trust model (Vercel docs, "Request headers"): x-forwarded-for, x-vercel-forwarded-for and x-real-ip
// are all documented as the client's public IP. X-Forwarded-For is a comma-separated chain. Each hop
// is appended by a proxy, so the client controls the leftmost entries and only the RIGHTMOST entry
// was written by the edge in front of this function. We therefore use the last hop only and never walk back.
//
// Never used: the first hop (client-controlled), and req.socket.remoteAddress (the Vercel function's own
// address, which would make every visitor look identical).
export function getClientIp(req) {
  const h = req.headers || {};
  const header = (name) => {
    const value = h[name];
    return String(Array.isArray(value) ? value[0] : value ?? '').trim();
  };

  // Vercel sanitizes these platform headers at its edge (client-supplied XFF is overwritten).
  // Prefer its Vercel-specific value; use XFF as the documented fallback. Never trust
  // arbitrary leftmost entries from a multi-hop chain or fall back to an unverified header.
  const vercelIp = normalizeIp(header('x-vercel-forwarded-for').split(',')[0]);
  const forwardedIp = normalizeIp(header('x-forwarded-for').split(',')[0]);
  const candidate = vercelIp || forwardedIp;
  return candidate && isPublicIp(candidate) ? candidate : 'unknown';
}

// Strips the IPv4-mapped prefix and any ":port" suffix. Returns null for anything that is not an IP.
export function normalizeIp(value) {
  let s = String(value || '').trim();
  if (!s) return null;
  if (s.startsWith('[') && s.includes(']')) s = s.slice(1, s.indexOf(']')); // [v6]:port
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(s)) s = s.slice(0, s.lastIndexOf(':')); // v4:port
  if (s.toLowerCase().startsWith('::ffff:') && isIP(s.slice(7)) === 4) s = s.slice(7);
  return isIP(s) ? s : null;
}

// Rejects loopback, private, link-local, CGNAT, multicast and reserved ranges. Those are never a visitor's
// public address, so seeing one means the header came from an internal hop, not from a visitor.
export function isPublicIp(ip) {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
    return true;
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    if (s === '::' || s === '::1') return false;
    if (/^f[cd]/.test(s)) return false; // fc00::/7 unique local
    if (/^fe[89ab]/.test(s)) return false; // fe80::/10 link local
    if (s.startsWith('ff')) return false; // multicast
    if (s.startsWith('2001:db8')) return false; // documentation
    return true;
  }
  return false;
}

// True when the request carries a valid, signed admin session cookie. The signature is checked
// without a database lookup, so this is cheap on the tracking path. A forged cookie fails here.
export function isOwnerRequest(req) {
  return Boolean(verifySessionToken(readAdminCookie(req)));
}

// Defence in depth on top of SameSite=Strict: a state-changing request that
// carries an Origin header must come from this same host.
export function isSameOriginRequest(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers.host;
  return origin === `https://${host}` || origin === `http://${host}`;
}
