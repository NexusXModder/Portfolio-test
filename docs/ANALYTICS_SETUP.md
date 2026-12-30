# Nexus Intelligence: setup guide

This guide adds privacy-friendly visitor analytics and a passcode-protected dashboard to the portfolio. It runs on Vercel, with a Neon Postgres database.

## 1. Architecture

```
Browser (index.html)
  analytics.js ──POST /api/track──▶ api/track.js ──▶ Neon Postgres
                                                    (visitors, sessions, page_views)
Owner browser
  /nexus-intelligence/        static login page (login.js)
  POST /api/admin/login       checks ADMIN_PASSCODE, sets HttpOnly session cookie
  /nexus-intelligence/dashboard ──rewrite──▶ api/admin/dashboard  (session required)
  /api/admin/stats|visitors|export|clear     (session required, one router function)
Vercel cron (daily 03:17 UTC) ──▶ api/cron/retention ──▶ deletes data past retention
```

Files:

| Path | Purpose |
|---|---|
| `analytics.js` | Client tracker. Random IDs, no permission prompts, honours DNT/GPC, opt-out API. |
| `api/track.js` | Receives events, validates them, stores them. Idempotent on `event_id`. |
| `api/admin/[action].js` | Admin router: login, logout, session, dashboard page, stats, visitors, CSV export, clear. |
| `api/cron/retention.js` | Daily deletion of data past `ANALYTICS_RETENTION_DAYS`. |
| `lib/analytics.js` | Pure helpers: user-agent parsing, IP truncation, traffic-source rules, validation, CSV escaping. |
| `lib/security.js` | Passcode check (constant time), signed session tokens, cookie builder, same-origin check. |
| `lib/queries.js` | All SQL, parameterised through the Neon tagged-template client. |
| `lib/db.js`, `lib/errors.js` | Neon client and configuration error type. |
| `db/migrations/001_init.sql` | Full schema. |
| `scripts/migrate.mjs` | Applies migrations, tracks them in `schema_migrations`. |
| `nexus-intelligence/` | Login page (`index.html`, `login.js`). |
| `private-admin/dashboard.html` | Dashboard UI. Served only through the authenticated function. |
| `vercel.json` | Rewrite, cron schedule, function file inclusion, `noindex` headers. |
| `.env.example` | Every environment variable, with its source. |

### Why Neon for the database

Compared options:

- **Neon Postgres (recommended).** Serverless Postgres with an HTTP driver, so each query is one HTTPS request and needs no long-lived connection pool. It is available as a Vercel Marketplace integration, which sets `DATABASE_URL` for you. The free plan includes 1 GB storage per project and 100 compute-hours per month, and compute suspends after 5 minutes idle. That suits a portfolio's traffic.
- **Supabase Postgres.** Also solid, but free projects pause after 7 days of low activity and need a manual resume. A portfolio with occasional traffic can hit that. You would also be paying for features (auth, storage) this project does not use.
- **MongoDB Atlas.** Has a free tier, but the analytics here are relational (sessions to page views, grouped by day, week and month). In Postgres that is plain SQL, and the schema enforces integrity.
- **Vercel Marketplace databases.** Neon is one of them. Installing Neon through the Marketplace gives you the same database with billing through Vercel and automatic environment variables, so the practical choice is "Neon, via the Marketplace."

## 2. Accounts and services you need

| Service | Why | Cost | Notes |
|---|---|---|---|
| GitHub | Hosts the repo Vercel deploys from | Free | Already in use. |
| Vercel | Hosts the static site and the `/api` functions | Hobby is free | Hobby cron jobs run **once per day** (times can drift up to about an hour). Enough for retention. |
| Neon | Postgres database | Free tier | 1 GB storage per project, 100 compute-hours per month, auto-suspend after 5 min idle. The first request after a pause takes a fraction of a second longer. |
| Formspree | Existing contact form | Unchanged | Not touched by this work. |

No GeoIP or IP-intelligence API key is needed. Country, region and city come from Vercel's request headers. ISP or organisation names would require a paid external provider, which this work does not include.

## 3. Create the database (Neon, through Vercel)

1. Open your project on vercel.com, go to **Storage** (or **Marketplace**), and choose **Neon** (Postgres).
2. Click **Create**, pick the free plan, and choose a region close to your visitors and to Vercel's function region.
3. When asked to connect it to a project, select your portfolio project and the **Production** (and optionally Preview and Development) environments. Vercel adds `DATABASE_URL` automatically.

Alternative without the Marketplace: create a project at neon.com, open **Dashboard > Connect**, and copy the connection string. It looks like `postgres://user:password@ep-xxx.region.aws.neon.tech/neondb?sslmode=require`.

## 4. Generate your secrets

Run these in a terminal. They produce random values that never need to be memorised:

```bash
openssl rand -hex 32   # use for SESSION_SECRET
openssl rand -hex 32   # use for CRON_SECRET
```

Choose `ADMIN_PASSCODE` yourself: a passphrase of at least 12 characters, kept in a password manager.

## 5. Environment variables

| Variable | Required | Where the value comes from |
|---|---|---|
| `DATABASE_URL` | Yes | From Neon (automatic with the Marketplace integration, or copied from the Neon console). |
| `ADMIN_PASSCODE` | Yes | You create it. At least 12 characters. |
| `SESSION_SECRET` | Yes | You generate it (`openssl rand -hex 32`). At least 32 characters. Do not change it after go-live. |
| `CRON_SECRET` | Yes | You generate it (`openssl rand -hex 32`). Vercel sends it to the cron job. |
| `ANALYTICS_RETENTION_DAYS` | Optional | Default 180. Range 7 to 730. |
| `GEOIP_API_KEY` | Not used | Not needed. See section 2. |

Add these in **Vercel > Project > Settings > Environment Variables**, for the **Production** environment at minimum. Enter `SESSION_SECRET`, `CRON_SECRET` and `ADMIN_PASSCODE` as **Sensitive** variables if your plan offers that option.

## 6. Local development

Prerequisites: Node.js 22.9 or later, and the Vercel CLI (run through `npx`, so it needs no global install).

```bash
# 1. Install dependencies
npm install

# 2. Create local secrets (never commit this file)
cp .env.example .env.local
#    then edit .env.local: paste DATABASE_URL, ADMIN_PASSCODE, SESSION_SECRET, CRON_SECRET

# 3. Apply the schema to your database
npm run db:migrate

# 4. Run the full site, including the /api functions
npm run dev            # runs: npx vercel dev

# 5. Run unit tests
npm test
```

Notes:

- `npm run static` (or `npm start`) runs only the static site with Python. The analytics API will not respond there, so the dashboard login will show "The analytics API is not running here."
- `npx vercel dev` may ask you to log in and link the project the first time. Choose the existing project. It reads environment variables from `.env.local`.

## 7. Deploy through GitHub and Vercel

1. Commit and push the changes. Run `git status` first and confirm `.env.local` is not listed.
2. In Vercel, the project already imports from GitHub, so pushing to `main` deploys to production. Pull requests get preview deployments.
3. If Vercel shows a warning about the cron schedule on a Hobby plan, the schedule in `vercel.json` (`17 3 * * *`, once daily) is already compliant.
4. Run the migration once against the production database. From your machine, with `DATABASE_URL` pointing at production:
   ```bash
   npm run db:migrate
   ```
   Migrations are idempotent, so running it again later is safe. Vercel does not run migrations on deploy, which keeps schema changes deliberate.

## 8. Test the admin login

1. Open `https://YOUR-DOMAIN/nexus-intelligence/`.
2. Enter a wrong passcode once. You should see "Incorrect passcode." and the field clears.
3. Enter your real passcode. You should land on `/nexus-intelligence/dashboard`.
4. Check the cookie in your browser's developer tools (Application, Cookies): `__Host-nx_admin` should be HttpOnly, Secure and SameSite=Strict. Nothing about the passcode should appear in localStorage or sessionStorage.
5. Click **Sign out**. Visiting `/nexus-intelligence/dashboard` should send you back to the login page.
6. Rate limiting: five wrong passcodes from one IP within 15 minutes lock that IP for 10 minutes.

## 9. Verify that events are recorded

1. Open your portfolio in a normal browser window (not private, and without Do Not Track or Global Privacy Control enabled, or analytics will correctly stay off).
2. Click through a couple of sections (the hash links change the section).
3. Open the dashboard. "Live now" should show at least 1 within a few seconds, and "Page views" should rise.
4. Under Visitor sessions, your row should show your country and device. If you are on a home network, the IP is shown truncated, for example `203.0.113.0/24`.
5. Check the cron job: in Vercel, open **Settings > Cron Jobs** and confirm `/api/cron/retention` is listed. Test it manually with:
   ```bash
   curl -H "Authorization: Bearer $CRON_SECRET" https://YOUR-DOMAIN/api/cron/retention
   ```
   Expect `{"ok":true,"retentionDays":180}`.

Troubleshooting:

- **Dashboard shows "Server is not configured."** A required variable is missing or too short. Check the names in Vercel exactly as written in section 5, then redeploy (env changes apply to new deployments).
- **Events never appear.** Open Vercel's function logs for `/api/track`. Errors are logged there while the visitor sees nothing.
- **Analytics stay off for you.** Your browser sends Do Not Track or Global Privacy Control, or you pressed the opt-out button on the privacy page. Use `window.nexusAnalytics.optIn()` in the console to re-enable.
- **Cron says 401.** `CRON_SECRET` is missing from the environment, or the request lacks the `Authorization: Bearer` header. Vercel's scheduler sends it automatically once the variable is set.

## 10. What is stored, and privacy controls

Stored per visit: random visitor hash, session times, landing page and section views, referrer domain (no query string), UTM tags, device category, browser, OS, screen and viewport size, language, timezone, connection type, country, region, city, and an IP address truncated to /24 (IPv4) or /48 (IPv6).

Not stored: full IP addresses, raw browser IDs (only an HMAC), query strings, GPS coordinates, anything typed on the page, or the passcode.

Controls:

- Visitors: Do Not Track and Global Privacy Control are honoured in the browser and on the server. A button on the privacy page turns analytics off per device.
- Bots and automated clients are not recorded.
- Retention: the daily cron deletes data past `ANALYTICS_RETENTION_DAYS`.
- Owner: "Clear data" in the dashboard requires typing `DELETE ALL ANALYTICS`.
- Exports: CSV cells starting with `=`, `+`, `-` or `@` are neutralised against spreadsheet formula injection.

## 11. Security summary

- Passcode compared in constant time against a server-side environment variable. Never sent to the browser, never stored.
- Session cookie: random 256-bit token, HMAC-signed with `SESSION_SECRET`. Only a SHA-256 of the token is stored in the database. Attributes: HttpOnly, SameSite=Strict, Secure on Vercel, `__Host-` prefix.
- Sessions expire after 2 hours idle or 12 hours absolute. Logout deletes the server-side row.
- Brute-force protection: five failed passcodes per IP within 15 minutes trigger a 10-minute lock. After the lock expires, the next failed attempt starts a fresh counter window.
- Every admin data endpoint checks the session on the server. Unauthenticated requests get 401 or a redirect.
- SQL: every value is a bound parameter. Search terms are escaped for LIKE.
- Dashboard response carries a nonce-based Content-Security-Policy. Visitor-supplied strings (user agents, referrers, paths) are inserted with `textContent` only.
- Caveats: the rate limit is per IP, so a determined attacker with many IPs can keep guessing slowly. Use a long passphrase. The dashboard HTML shell is a static file in `private-admin/`. It contains no data and cannot be used without the APIs, but if you need it completely unreachable, serve it only from the function and verify with `curl -I https://YOUR-DOMAIN/private-admin/dashboard.html` after deploying (expect 404; if you get 200, tell me and I will move it).

## 12. Commands cheat sheet

```bash
npm install            # install @neondatabase/serverless
npm run db:migrate     # apply db/migrations (needs DATABASE_URL)
npm run dev            # full local site with /api (npx vercel dev)
npm run static         # static only, python http.server on :8080
npm test               # unit tests for analytics and security helpers
```
