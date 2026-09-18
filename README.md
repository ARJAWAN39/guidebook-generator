# Guidebook Evidence Pipeline

Phase one of the WordPress guidebook generator. It safely crawls a supplied WordPress site, inventories its management workflows, validates navigation, and captures clean screenshot evidence plus element coordinates. AI writing and image annotation are intentionally deferred until the evidence is complete.

## Architecture

- Next.js 16 control UI and capability-protected scan API
- BullMQ/Redis job queue
- Dedicated Crawlee + Playwright browser worker
- PostgreSQL scan metadata, links, inventory, targets, and findings
- S3-compatible encrypted credential vault and screenshot storage

The worker runs in read-only mode. It blocks publishing, saving, uploading, deletion, updates, checkout, logout, and unapproved POST/PUT/PATCH/DELETE requests.

Target DNS is validated against private/reserved ranges and pinned for browser navigation; every redirect and external link is independently revalidated. Production workers should additionally run behind an egress firewall that denies private networks and cloud metadata endpoints.

## Local setup

1. Copy `.env.example` to `.env`. Replace `SCAN_ENCRYPTION_KEY` before any non-local use.
2. Start infrastructure and both application processes:

   ```bash
   docker compose up --build
   ```

3. Open `http://localhost:3000`.

For development outside Docker, start PostgreSQL, Redis, and S3/MinIO, then run:

```bash
npm install
npm run db:migrate
npm run dev
```

In a second terminal:

```bash
npm run worker
```

## Required production configuration

See `.env.example`. Use managed PostgreSQL, Redis, and private S3-compatible storage. `SCAN_ENCRYPTION_KEY` must decode to exactly 32 bytes and must be shared only by the web API and worker. Do not put it in a `NEXT_PUBLIC_` variable.

For the simplest hosted test, use the included `render.yaml` Blueprint and
follow [`docs/RENDER_DEPLOYMENT.md`](docs/RENDER_DEPLOYMENT.md). It creates a
free web service that runs the UI and Playwright worker together, plus free
PostgreSQL and Redis resources. A Cloudflare R2 or other S3-compatible bucket is
the only external resource you need to supply. This shared 512 MB setup is for
functional testing; production should run the worker as a dedicated service.

The scan access token is returned once to the browser and stored only as a SHA-256 hash. WordPress credentials are encrypted client-side by the API before object storage, referenced by opaque key in the queue/database, and deleted at terminal scan completion. Evidence is deleted after 30 days by the worker retention sweep.

## Commands

```bash
npm run dev          # Next.js development server
npm run worker       # browser scan worker
npm run db:migrate   # create/update scan tables
npm test             # unit tests
npm run lint         # ESLint
npm run build        # production build
```

## Phase-one boundaries

Supported adapters are WordPress core/Gutenberg, Elementor, WooCommerce, ACF, and registered custom post types. Unknown plugin pages are inventoried and reported as unsupported rather than operated by an AI agent. Standard WordPress login is supported; MFA, CAPTCHA, and SSO are returned as blocked authentication cases.
