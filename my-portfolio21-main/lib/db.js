// Serverless Postgres client (Neon HTTP driver).
// Each query is a single HTTPS request, so there is no pool to exhaust and no
// long-lived connection to keep open between Vercel function invocations.
import { neon } from '@neondatabase/serverless';
import { ConfigError } from './errors.js';

let client;

export function db() {
  if (client) return client;
  const url = process.env.DATABASE_URL;
  if (!url) throw new ConfigError('DATABASE_URL is not set.');
  client = neon(url);
  return client;
}
