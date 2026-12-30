// GET /api/cron/retention: deletes analytics older than ANALYTICS_RETENTION_DAYS.
// Scheduled by vercel.json. Vercel sends "Authorization: Bearer $CRON_SECRET".
import { createHash, timingSafeEqual } from 'node:crypto';
import * as q from '../../lib/queries.js';

const digest = (s) => createHash('sha256').update(s).digest();

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET || '';
  if (secret.length < 16) return res.status(500).json({ error: 'CRON_SECRET is not configured.' });

  const provided = String(req.headers.authorization || '');
  if (!timingSafeEqual(digest(provided), digest(`Bearer ${secret}`))) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }

  const configured = Number(process.env.ANALYTICS_RETENTION_DAYS || 180);
  const days = Number.isFinite(configured) ? Math.min(730, Math.max(7, Math.round(configured))) : 180;
  try {
    await q.applyRetention(days);
    return res.status(200).json({ ok: true, retentionDays: days });
  } catch (err) {
    console.error('[nexus-intelligence] retention failed:', err?.message || err);
    return res.status(500).json({ error: 'Retention job failed.' });
  }
}
