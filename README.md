# NexusXModder — Developer Portfolio

Static, dependency-free portfolio site.

## Edit projects
All project data lives in `projects.js`. Add a block, give it a unique `id`, and set:
- `name`, `tagline`, `description`, `features`, `technologies`, `category`, `status`
- `liveUrl` and `githubUrl` (empty string hides the button)
- `featured: true` for the FEATURED PROJECT carousel, `false` for MORE PROJECTS
- `image` (optional): leave empty to use `projects/<id>.svg`, or set a path to a real screenshot.

## Run locally
Static preview only:
```bash
npm run static     # python3 -m http.server 8080
```
Full site with the analytics API (needs `.env.local`, see below):
```bash
npm install
npm run dev        # npx vercel dev
```

## Deploy
Deployed on Vercel from GitHub. Static files are served from the repo root; the analytics API lives in `api/` as serverless functions.

## Visitor analytics and admin dashboard
Privacy-friendly analytics are stored in Neon Postgres. The owner-only dashboard is at `/nexus-intelligence/` (linked from the hamburger menu). Full setup, environment variables and privacy notes: [docs/ANALYTICS_SETUP.md](docs/ANALYTICS_SETUP.md).

Database: `npm run db:migrate`. Unit tests: `npm test`.

## Contact
- Instagram: https://www.instagram.com/ariyan.inf3cted/
- Telegram: https://t.me/NexusXModder
- WhatsApp: https://wa.me/8801985025080
- GitHub: https://github.com/NexusXModder


## Header typewriter
The header wordmark types out each scene in Share Tech Mono: NexusXModder, developer, Instagram, GitHub, Telegram, what I build, then loops.
- Scenes are the `SCENES` array in `swarm/type-hero.js`. Each line shrinks to fit the slot, so text is never cut off.
- Plain DOM and CSS. No dependencies, no build step. Respects `prefers-reduced-motion` (shows the static name).
- To remove it, restore `<span>NexusXModder</span>` in the header brand and delete the `swarm/` folder, its `<link>`, and its `<script type="module">`.
