// Applies db/migrations/*.sql in filename order, each inside its own transaction.
// Already-applied files are recorded in schema_migrations and skipped.
// Usage: npm run db:migrate   (reads DATABASE_URL from .env.local or the environment)
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Pool } from '@neondatabase/serverless';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'db', 'migrations');

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Add it to .env.local (see docs/ANALYTICS_SETUP.md).');
  process.exit(1);
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const client = await pool.connect();

try {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);

  const applied = new Set((await client.query('SELECT version FROM schema_migrations')).rows.map((r) => r.version));
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();

  let count = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    const sqlText = await readFile(path.join(dir, file), 'utf8');
    console.log(`Applying ${file} ...`);
    await client.query('BEGIN');
    try {
      await client.query(sqlText);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
      await client.query('COMMIT');
      count += 1;
    } catch (err) {
      await client.query('ROLLBACK');
      throw new Error(`${file} failed: ${err.message}`);
    }
  }
  console.log(count ? `Done. Applied ${count} migration(s).` : 'Database is already up to date.');
} finally {
  client.release();
  await pool.end();
}
