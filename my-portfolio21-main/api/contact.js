import { verifyTurnstile } from '../lib/turnstile.js';
import { isSameOriginRequest } from '../lib/security.js';

const FORMSPREE_ENDPOINT = 'https://formspree.io/f/mnppbwqj';
const MAX_NAME = 100;
const MAX_EMAIL = 150;
const MAX_MESSAGE = 2000;

const send = (res, status, body) => res.status(status).json(body);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return send(res, 405, { error: 'Method not allowed.' });
  }
  if (!isSameOriginRequest(req)) return send(res, 403, { error: 'Request rejected.' });

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  // Formspree-style honeypot: silently accept but never forward bot submissions.
  if (typeof body._gotcha === 'string' && body._gotcha.trim()) {
    return send(res, 200, { ok: true });
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (
    !name || name.length > MAX_NAME ||
    !email || email.length > MAX_EMAIL ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !message || message.length > MAX_MESSAGE
  ) {
    return send(res, 400, { error: 'Please check your name, email and message.' });
  }

  if (!process.env.TURNSTILE_SECRET_KEY) {
    return send(res, 503, { error: 'Secure verification is temporarily unavailable.' });
  }

  const hostname = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  const verified = await verifyTurnstile({
    token: body.turnstileToken,
    secret: process.env.TURNSTILE_SECRET_KEY,
    hostname,
    action: 'contact',
  });
  if (!verified) return send(res, 403, { error: 'Verification expired or failed. Please verify again.' });

  try {
    const upstream = await fetch(FORMSPREE_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        name,
        email,
        message,
        _subject: 'New message from NexusXModder portfolio',
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!upstream.ok) {
      return send(res, 502, { error: 'Message delivery failed. Please try again later.' });
    }
    return send(res, 200, { ok: true });
  } catch {
    return send(res, 502, { error: 'Message delivery failed. Please try again later.' });
  }
}
