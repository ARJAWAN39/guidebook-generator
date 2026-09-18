# Guidebook Generator Project Handoff

Last updated: 2026-08-21

## 1. Project Summary

This project is a WordPress guidebook generator.

The long-term goal is:

1. A website designer builds a WordPress website for a client.
2. The designer gives this system the WordPress site URL and temporary admin credentials.
3. The system logs in automatically.
4. It crawls the WordPress admin and public website safely.
5. It captures screenshots of every important screen and workflow.
6. Later phases will use AI to annotate screenshots with red highlight boxes/arrows and generate a detailed professional guidebook.
7. The final guidebook should be detailed enough that a non-technical client can manage the WordPress site.

The current project is focused on Phase One: automated evidence collection plus the first AI-understanding layer needed before final professional document generation.

## 2. Current Phase

Phase One is the Playwright automation and evidence pipeline.

Current implemented flow:

1. User enters WordPress site URL, username, and password.
2. API validates and stores encrypted credentials temporarily.
3. Scan job is queued in Redis/BullMQ.
4. Worker logs into WordPress using Playwright.
5. Worker crawls safe admin/public links using Crawlee + Playwright.
6. Worker blocks risky actions like save, publish, delete, checkout, upload, logout, and unsafe POST/PUT/PATCH/DELETE.
7. Worker captures screenshots and screen metadata.
8. Worker stores screenshots in S3-compatible storage, currently Cloudflare R2 on Render.
9. PostgreSQL stores scan metadata, links, inventory, screenshots, findings, progress, and status.
10. UI shows scan status, captured screens, links, inventory, findings, and manifest output.

AI writing and red highlight boxes are now partially implemented. The remaining work is to improve crawl coverage, add stronger multimodal screenshot reasoning, improve annotation quality, and export polished DOCX/PDF guidebooks.

## 3. Tech Stack

- Next.js 16.3.0
- React 19
- TypeScript
- Playwright
- Crawlee
- BullMQ
- Redis or Render Key Value
- PostgreSQL
- S3-compatible object storage
- Cloudflare R2 for deployed screenshot/evidence storage
- Docker
- Render Blueprint for free hosted testing

Important files:

- `app/page.tsx`: main UI
- `app/components/EvidenceDashboard.tsx`: scan result dashboard
- `app/api/scans/route.ts`: create scan API
- `app/api/scans/[scanId]/route.ts`: scan status API
- `app/api/scans/[scanId]/manifest/route.ts`: manifest API
- `worker/index.ts`: background scan worker
- `lib/scans/run-scan.ts`: main crawl and evidence pipeline
- `lib/ai/system-understanding.ts`: classifies the site into workflows, content model, commerce mode, and guidebook strategy
- `lib/ai/browser-agent.ts`: chooses the next Playwright exploration action from observed WordPress state
- `lib/ai/synthesizer.ts`: turns representative evidence into guidebook content
- `lib/scans/authenticate.ts`: WordPress login flow
- `lib/scans/browser-guards.ts`: safety guard that blocks risky browser requests
- `lib/scans/action-classifier.ts`: classifies safe vs dangerous links/actions
- `lib/scans/extract.ts`: extracts page/screen metadata, links, inventory, and targets
- `lib/scans/object-store.ts`: S3/R2 storage
- `lib/scans/db.ts`: PostgreSQL access
- `lib/scans/schema.ts`: database schema
- `lib/scans/config.ts`: environment config
- `Dockerfile`: production container
- `compose.yaml`: local Docker development stack
- `render.yaml`: Render deployment Blueprint
- `docs/RENDER_DEPLOYMENT.md`: Render setup guide

## 4. Local Development

The simplest local path is Docker Compose:

```bash
docker compose up --build
```

Then open:

```text
http://localhost:3000
```

Local services from `compose.yaml`:

- Next.js web app on port `3000`
- Worker process
- PostgreSQL
- Redis
- MinIO object storage on port `9000`
- MinIO console on port `9001`

Alternative non-Docker development:

```bash
npm install
npm run db:migrate
npm run dev
```

In a second terminal:

```bash
npm run worker
```

This requires PostgreSQL, Redis, and S3/MinIO to already be running.

## 5. Production and Render Deployment

Render was used because it gives a public URL and can create the app, database, and Redis-like queue from `render.yaml`.

Current Render setup:

- `guidebook-gen-web`: free web service
- `guidebook-gen-db`: free PostgreSQL
- `guidebook-gen-queue`: free Key Value service
- Cloudflare R2 bucket: `guidebook-evidence`

The Render free setup runs both the Next.js app and scan worker inside the same web service using:

```bash
node scripts/start-render-free.mjs
```

This was done to avoid the paid Render background worker.

Important limitation:

Render free is only for functional testing. It has low memory, and Playwright/Chromium needs more memory for real crawling.

Known Render warning seen:

```text
Memory is critically overloaded. Using 224 MB of 128 MB (175%).
```

This means the app started, but the free instance is under memory pressure. Large scans can fail or become unstable.

Recommended production hosting:

- VPS or paid Render services
- Minimum VPS: 2 vCPU, 4 GB RAM, 40 GB disk
- Better VPS: 4 vCPU, 8 GB RAM, 80 GB disk

Recommended production architecture:

```text
VPS or paid hosting
├─ Next.js web app
├─ Dedicated worker
├─ PostgreSQL
├─ Redis
└─ Playwright/Chromium

Cloudflare R2
└─ screenshots and evidence storage
```

If using a VPS, Render is not required.

## 6. Cloudflare R2 Setup

Bucket:

```text
guidebook-evidence
```

Required Render environment variables:

```text
S3_ENDPOINT=https://ACCOUNT_ID.r2.cloudflarestorage.com
S3_PUBLIC_ENDPOINT=https://ACCOUNT_ID.r2.cloudflarestorage.com
S3_BUCKET=guidebook-evidence
S3_ACCESS_KEY_ID=<R2 access key ID>
S3_SECRET_ACCESS_KEY=<R2 secret access key>
```

Other Render variables are handled by `render.yaml`:

```text
S3_REGION=auto
S3_FORCE_PATH_STYLE=false
S3_DISABLE_SERVER_ENCRYPTION=true
SCAN_ENCRYPTION_KEY=<generated by Render>
SCAN_WORKER_CONCURRENCY=1
SCAN_BROWSER_CONCURRENCY=1
```

Important:

- Do not paste R2 secrets into chat.
- Do not screenshot secret values.
- The R2 API token should use Object Read & Write permission.
- Restrict the token to the `guidebook-evidence` bucket.

## 7. Recent Progress and Fixes

Important commits:

```text
e5ad4e5 feat: add WordPress evidence scanning pipeline
0d62e99 chore: add free Render testing mode
521ab36 fix: tolerate WordPress login redirects
b081c00 fix: retry admin after WordPress login
9149d08 fix: accept WordPress admin URL after login
2a04ea4 fix: install process tools for crawler runtime
```

What was fixed:

- Added Phase One scan pipeline.
- Added free Render Blueprint mode.
- Removed paid Render background worker from test deployment.
- Made WordPress login more tolerant of redirect timing.
- Retried `/wp-admin/` after login for sites that redirect to the public homepage.
- Accepted `/wp-admin/` as authenticated when no login form is present.
- Installed `procps` in Docker because Crawlee/Apify needs the Linux `ps` command.

Errors already solved:

```text
locator.click: Timeout 30000ms exceeded
```

Cause: Playwright waited too strictly after clicking WordPress login.

```text
blocked_authentication:
WordPress login did not reach the admin dashboard. Final URL: https://fastbikes.com.my/wp-admin/; title: Dashboard ‹ Fast Bikes — WordPress
```

Cause: Login succeeded, but success detection was too narrow.

```text
scan_failed:
spawn ps ENOENT
```

Cause: Docker image did not include `ps`. Fixed by installing `procps`.

## 8. Current Known Issues

1. Render free memory is too low for reliable crawling.

   The scanner may still start, but Chromium can overload the free instance.

2. Full guidebook generation is not implemented yet.

   Current project collects evidence. AI explanation, red highlight boxes, arrows, and final document export are future phases.

3. WCAG/accessibility checking is not implemented yet.

   It can be added later using `axe-core` or `@axe-core/playwright`.

4. Render free PostgreSQL expires after 30 days.

   This is acceptable for testing, not production.

5. Temporary untracked local files exist:

   ```text
   FastBikes-Website-User-Guide.docx
   docx_dump.txt
   read_docx.py
   ```

   These were not committed.

## 9. Current Verification Commands

These were used repeatedly after fixes:

```bash
npm run lint
npm test
npm run build
```

Latest successful local checks:

- ESLint passed
- Vitest passed: 19 tests
- Next.js production build passed

Docker is not installed on the current local machine, so full image build was not verified locally. Render is doing the actual Docker build.

## 10. What To Do Next

Immediate next step:

1. Wait for Render to deploy commit `2a04ea4`.
2. Run the scan again.
3. If it fails, copy the exact error message.
4. If Render logs show memory overload or crash, move testing to VPS or upgrade hosting.

Recommended next engineering step:

1. Add better scan diagnostics:
   - current page URL
   - title
   - stage
   - screenshot of failure page
   - browser console errors
   - memory status

2. Add configurable scan modes:
   - small test scan
   - medium scan
   - full site scan

3. Add WCAG/accessibility audit as an optional evidence layer:
   - install `@axe-core/playwright`
   - run accessibility checks after each page settles
   - store violations in findings
   - later include accessibility tips in guidebook

4. Start Phase Two:
   - generate screenshot annotations
   - draw red highlight boxes
   - add arrows
   - connect target elements from `extract.ts` to annotated images

5. Start Phase Three:
   - AI writes tutorial text for each screen
   - organize guidebook into sections
   - export as PDF/DOCX/HTML

## 11. Product Roadmap

Phase One: Evidence Automation

- WordPress login
- Safe crawling
- Link checking
- Screenshot capture
- Inventory extraction
- Store evidence
- UI dashboard

Status: mostly implemented, currently being stabilized on hosted infrastructure.

Phase Two: Visual Annotation

- Identify important UI features per screenshot
- Draw red boxes
- Draw arrows
- Generate annotated screenshot variants

Status: not implemented.

Phase Three: AI Tutorial Writing

- Explain each feature
- Write step-by-step instructions
- Use non-technical language
- Group by WordPress area

Status: not implemented.

Phase Four: Guidebook Export

- Generate professional guidebook
- Export to PDF/DOCX/HTML
- Include table of contents
- Include screenshots, annotations, instructions, and accessibility notes

Status: not implemented.

Phase Five: Production Hardening

- VPS or paid worker deployment
- Job retries
- Better observability
- Failure screenshots
- Admin role checks
- Scan limits per plan
- Security audit
- Client-ready guidebook templates

Status: not implemented.

## 12. Important Safety Rules

The scanner must not modify client websites.

It should avoid:

- publishing
- updating
- saving
- deleting
- uploading
- checkout/payment actions
- logout
- POST/PUT/PATCH/DELETE unless explicitly known safe

The worker currently blocks dangerous requests through `browser-guards.ts` and classifies links through `action-classifier.ts`.

Credentials should be:

- temporary
- limited to the target WordPress site
- deleted after scan completion
- never shown in logs
- never pasted into chat

## 13. Useful Commands

Check repo status:

```bash
git status --short
```

Run tests:

```bash
npm test
```

Run lint:

```bash
npm run lint
```

Run production build:

```bash
npm run build
```

Run local Docker stack:

```bash
docker compose up --build
```

Run worker manually:

```bash
npm run worker
```

Run database migration:

```bash
npm run db:migrate
```

## 14. Resume Checklist

## 15. Latest Checkpoint: AI Understanding Layer Deployed

Date: 2026-08-21

Live VPS app:

```text
http://111.90.147.90:3000/
```

VPS project path:

```text
/root/guidebook-gen
```

Docker services verified:

- `guidebook-gen-web-1`
- `guidebook-gen-worker-1`
- `guidebook-gen-postgres-1`
- `guidebook-gen-redis-1`
- `guidebook-gen-minio-1`

Current VPS object storage ports:

```text
MinIO API: http://111.90.147.90:9002
MinIO Console: http://111.90.147.90:9003
```

Important change:

The app no longer treats screenshots as isolated images only. It now builds a site-specific understanding layer before guidebook generation:

1. Captures screenshots from Playwright/AI browser exploration.
2. Dedupe repeated screenshots from the same workflow.
3. Extracts WordPress inventory before guidebook synthesis.
4. Inspects public product pages when product `View` links exist.
5. Reads public CTAs such as `Contact Us`, `WhatsApp`, `Enquiry`, `Request Quote`, and `Book Test Ride`.
6. Classifies WooCommerce as:
   - `direct_checkout` only when Add to Cart / Buy Now / checkout evidence exists.
   - `catalog_inquiry` when product pages behave like catalogue/contact pages.
   - `unknown_woocommerce` when WooCommerce exists but public selling/contact behavior is not clear.
7. Stores the result in `scans.system_understanding`.
8. Shows the result in the dashboard under `System Understanding`.

Files changed for this checkpoint:

- `lib/ai/system-understanding.ts`
- `lib/scans/run-scan.ts`
- `app/components/EvidenceDashboard.tsx`
- `lib/ai/ai.test.ts`
- `next.config.ts`

Validation completed locally:

```bash
npm test
npm run lint
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/next build
```

Result:

```text
25 tests passed
lint passed
TypeScript passed
Next production build passed
```

Validation completed on VPS:

```bash
docker compose build web worker
docker compose up -d
docker compose exec -T web npm run db:migrate
docker compose ps
curl -I http://127.0.0.1:3000/
docker compose logs --tail=60 web worker
```

Result:

```text
containers rebuilt and restarted
schema ready
web returned HTTP 200
worker listening on wordpress-evidence-scans
no startup errors in web/worker logs
```

Next engineering step:

Improve coverage. The current AI browser agent is still limited to a small number of turns. For a true A-to-Z WordPress guidebook, build a deterministic workflow planner that covers:

- Dashboard
- Pages
- Posts
- Media
- Menus
- Elementor pages/templates
- WooCommerce products
- WooCommerce settings/orders/coupons when present
- Custom post types such as motorcycle, accessory, slider, gallery
- Forms/contact/test ride workflows
- Users, plugins, appearance, settings as advanced/developer-only sections
- Public product/category pages to classify checkout vs enquiry behavior

MCP note:

MCP servers are not required for the current implementation. The practical path is to first make the internal evidence tools strong. Later, MCP can expose these tools as separate services:

- WordPress read-only evidence MCP
- Browser evidence MCP
- Commerce classifier MCP
- Guidebook RAG/memory MCP
- DOCX/PDF export MCP

When continuing this project:

1. Read this file.
2. Run `git status --short`.
3. Check the latest Render deployment commit.
4. Confirm whether the latest scan passes authentication.
5. Confirm whether screenshots are written to R2.
6. If Render memory fails, move to VPS or paid worker.
7. After crawler is stable, start screenshot annotation and AI guidebook writing.
