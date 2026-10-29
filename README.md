# AI Guidebook Generator

An end-to-end WordPress operations-manual generator. It safely inspects a supplied site, builds a deterministic workflow plan, captures annotated screenshot evidence, classifies the site and its business workflows, and synthesizes a client-facing guidebook. The production guide currently contains 19 core chapters, with capability-gated chapters for detected commerce and site tools.

## Architecture

- Next.js 16 control UI and capability-protected scan API
- BullMQ/Redis job queue
- Dedicated Crawlee + Playwright browser worker
- PostgreSQL scan metadata, links, inventory, targets, and findings
- S3-compatible encrypted credential vault and screenshot storage
- Dependency-aware `/api/health` readiness checks for PostgreSQL, Redis, and object storage
- Deterministic chapter modules, visual annotations, integrity checks, and guide quality review
- Repair workflow for section retry, individual figure recapture, and guide resynthesis
- Single-owner dashboard authentication and per-user scan history

The worker runs in read-only mode. It blocks publishing, saving, uploading, deletion, updates, checkout, logout, and unapproved POST/PUT/PATCH/DELETE requests.

Target DNS is validated against private/reserved ranges and pinned for browser navigation; every redirect and external link is independently revalidated. Production workers should additionally run behind an egress firewall that denies private networks and cloud metadata endpoints.

## Local setup

Use Node.js 22 LTS for local development and CI.

1. Copy `.env.example` to `.env`. Replace every `change-me` value and generate a unique `SCAN_ENCRYPTION_KEY`.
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

## Dashboard accounts

The dashboard is intentionally single-owner. On first launch, the UI opens a
setup dialog; the account it creates cannot be re-registered later. Passwords
must be at least 12 characters.

- **Remember me** keeps a persistent 30-day session. Without it the cookie ends
  with the browser and the server-side session is capped at 24 hours.
- **Recovery code** — account creation (and each password reset) displays a
  one-time 20-character code. Store it outside the browser. "Forgot password?"
  on the sign-in dialog exchanges that code for a new password. Generating a new
  code invalidates the previous one.
- **Break-glass reset** — if the recovery code is lost, run the reset script on
  the host. It sets a new password, revokes every session, and prints a fresh
  recovery code:

  ```bash
  npm run auth:reset -- --username owner
  ```

  Set `AUTH_RESET_PASSWORD` to skip the interactive prompt (useful in
  containers). The script reads `.env` when present.

## Required production configuration

See `.env.example`. Use managed PostgreSQL, Redis, and private S3-compatible storage. `SCAN_ENCRYPTION_KEY` must decode to exactly 32 bytes and must be shared only by the web API and worker. Do not put it in a `NEXT_PUBLIC_` variable.

For the simplest hosted test, use the included `render.yaml` Blueprint and
follow [`docs/RENDER_DEPLOYMENT.md`](docs/RENDER_DEPLOYMENT.md). It creates a
free web service that runs the UI and Playwright worker together, plus free
PostgreSQL and Redis resources. A Cloudflare R2 or other S3-compatible bucket is
the only external resource you need to supply. This shared 512 MB setup is for
functional testing; production should run the worker as a dedicated service.

The scan access token is returned once to the browser and stored only as a SHA-256 hash. WordPress credentials are encrypted by the API before object storage, referenced by an opaque key in the queue/database, and deleted at terminal scan completion. Evidence is deleted after 30 days by the worker retention sweep.

## Commands

```bash
npm run dev          # Next.js development server
npm run worker       # browser scan worker
npm run db:migrate   # create/update scan tables
npm test             # unit tests
npm run lint         # ESLint
npm run typecheck    # TypeScript without emitting files
npm run build        # production build
npm run check        # complete local release gate
```

## Security defaults

Preset scan credentials are kept in server environment variables (`PRESET_*_PASSWORD`).
The browser receives preset metadata only; it never receives preset usernames or passwords.
Rotate the WordPress password at the source site first, then update the corresponding
deployment secret and restart the web and worker services.

- Registration closes after the first owner account is created.
- Keep a new deployment private until that first owner account is created; the first-run registration page is intentionally the bootstrap path.
- Production sessions use Secure, HTTP-only, SameSite Strict cookies.
- Login and registration endpoints are rate-limited.
- Private/reserved scan targets and unsafe browser mutations are blocked.
- WordPress credentials are encrypted at rest and deleted when a scan reaches a terminal state.
- Evidence expires after 30 days by default.
- Docker-socket worker control is disabled by default. Do not enable it on a shared host.
- Run the project behind HTTPS and keep PostgreSQL, Redis, and object storage private.

See [SECURITY.md](SECURITY.md) for deployment requirements and vulnerability reporting.

## Current boundaries

Supported adapters are WordPress core/Gutenberg, Elementor, WooCommerce, ACF, and registered custom post types. Unknown plugin pages are inventoried and reported as unsupported rather than operated by an AI agent. Standard WordPress login is supported; MFA, CAPTCHA, and SSO are returned as blocked authentication cases.

Professional DOCX/PDF export remains a product milestone; the current supported output is the authenticated web guide and Markdown download/print workflow.
