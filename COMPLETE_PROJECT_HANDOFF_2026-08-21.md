# Complete Project Handoff: WordPress Guidebook Generator

Last updated: 2026-08-21

This file is written so the project can be continued in a new chat without needing the previous conversation history.

## 1. Project Goal

The project is a WordPress guidebook generator.

The intended product flow:

1. A website designer finishes a WordPress website for a client.
2. The designer gives this system the website URL and temporary WordPress admin credentials.
3. The system logs into WordPress automatically using Playwright.
4. The system safely explores the WordPress admin and public website.
5. The system captures screenshots of important screens/workflows.
6. The system highlights important UI features with red boxes/arrows.
7. The system uses AI to understand the specific website, not just generic WordPress.
8. The system generates a detailed professional guidebook.
9. The final guidebook should be detailed enough that a non-technical client can manage the WordPress website.

Important product expectation:

- The guidebook should not be a short 2-3 page document.
- It should be complete, organized, and client-friendly.
- The AI must understand each website’s actual business model.
- Example: Fast Bikes uses WooCommerce/product-like areas, but products may behave as catalogue/contact/enquiry items rather than normal direct checkout selling. The AI must not assume “WooCommerce = add to cart selling”.

## 2. Current Live URL and VPS

Current live app:

```text
http://111.90.147.90:3000/
```

Current VPS project path:

```text
/root/guidebook-gen
```

Current local workspace:

```text
/home/arjawan/Desktop/guidebook-gen
```

Current VPS services:

- `guidebook-gen-web-1`
- `guidebook-gen-worker-1`
- `guidebook-gen-postgres-1`
- `guidebook-gen-redis-1`
- `guidebook-gen-minio-1`

Current VPS object storage:

```text
MinIO API: http://111.90.147.90:9002
MinIO Console: http://111.90.147.90:9003
```

Security note:

- VPS credentials and storage/API secrets must not be pasted into future chats or committed to git.
- The VPS password was shared earlier in chat. Rotate it when possible.

## 3. Current Architecture

Current stack:

- Next.js 16.3.0
- React 19
- TypeScript
- Playwright
- BullMQ
- Redis
- PostgreSQL
- S3-compatible object storage
- MinIO on VPS
- Cloudflare R2 can also be used
- Docker Compose

Main runtime services:

```text
Next.js web app
├─ receives scan request
├─ stores temporary encrypted credentials
├─ shows progress/result dashboard
└─ displays generated guidebook/system understanding

Worker
├─ logs into WordPress using Playwright
├─ explores WordPress admin
├─ captures screenshots
├─ extracts inventory/links/screen state
├─ builds AI system understanding
└─ generates guidebook draft

PostgreSQL
├─ scans
├─ screens
├─ links
├─ inventory
├─ findings
├─ automation plan
├─ generated guidebook
└─ system understanding

Redis
└─ scan queue

MinIO / R2
└─ screenshots and evidence artifacts
```

## 4. Key Files

Core app:

- `app/page.tsx`: main scan UI.
- `app/components/EvidenceDashboard.tsx`: result dashboard with guidebook, screenshots, AI plan, system understanding, safety logs.
- `app/components/LoadingScanner.tsx`: scan progress UI.
- `app/api/scans/route.ts`: creates scan jobs.
- `app/api/scans/[scanId]/route.ts`: reads scan status.
- `app/api/scans/[scanId]/manifest/route.ts`: exports scan manifest.

Worker and scan pipeline:

- `worker/index.ts`: background worker entrypoint.
- `lib/scans/run-scan.ts`: main Playwright automation/evidence/AI pipeline.
- `lib/scans/authenticate.ts`: WordPress login handling.
- `lib/scans/browser-guards.ts`: prevents unsafe browser actions.
- `lib/scans/extract.ts`: extracts screen metadata, links, inventory, targets.
- `lib/scans/visual-annotator.ts`: injects red visual annotations/highlights and hides obstructive modals.
- `lib/scans/security.ts`: URL validation, redaction, SSRF-safe public URL checks.
- `lib/scans/db.ts`: DB read/write functions.
- `lib/scans/schema.ts`: DB schema/migrations.
- `lib/scans/types.ts`: scan types.
- `lib/scans/object-store.ts`: S3/MinIO/R2 artifact storage.

AI layer:

- `lib/ai/browser-agent.ts`: decides next Playwright action from observed WordPress page state.
- `lib/ai/system-understanding.ts`: builds the site-specific model: workflows, content model, commerce mode, caution areas.
- `lib/ai/synthesizer.ts`: turns evidence and understanding into guidebook content.
- `lib/ai/planner.ts`: plan/section structures and fallback plan logic.
- `lib/ai/provider.ts`: LLM provider/config utilities.
- `lib/ai/ai.test.ts`: tests for AI planner/synthesizer/system understanding.

Deployment/config:

- `compose.yaml`: Docker Compose stack. VPS uses MinIO ports `9002` and `9003`.
- `Dockerfile`: production image.
- `next.config.ts`: Next config. Currently sets `experimental.useTypeScriptCli: false` due Next 16 local/VPS build issue.
- `scripts/migrate.ts`: DB migration runner.
- `.env.example`: env template.

Docs/handoff:

- `PROJECT_HANDOFF.md`: previous running handoff.
- `WORDPRESS_SYSTEM_UNDERSTANDING.md`: Fast Bikes-specific understanding notes.
- `COMPLETE_PROJECT_HANDOFF_2026-08-21.md`: this file.

## 5. What Has Been Implemented So Far

### 5.1 Scan Request Flow

Implemented:

1. User enters site URL, username, password, and guidebook prompt.
2. API validates the request.
3. Credentials are encrypted/stored temporarily.
4. Scan job is queued through BullMQ/Redis.
5. UI polls status and shows progress.

### 5.2 WordPress Authentication

Implemented:

- Playwright logs into `/wp-login.php` / `/wp-admin/`.
- Login handling is tolerant of WordPress redirects.
- It now accepts successful login when final URL is `/wp-admin/` and no login form is present.
- Fixed prior false authentication failure on Fast Bikes where WordPress reached dashboard but code still marked blocked.

Solved errors:

```text
locator.click: Timeout 30000ms exceeded
```

Cause:

- Playwright waited too strictly after clicking login.

```text
blocked_authentication:
WordPress login did not reach the admin dashboard. Final URL: https://fastbikes.com.my/wp-admin/; title: Dashboard ‹ Fast Bikes — WordPress
```

Cause:

- Login actually succeeded, but success detection was too narrow.

### 5.3 Safe Playwright Automation

Implemented:

- Browser guards prevent mutation requests and dangerous navigation.
- Unsafe actions are blocked/logged.
- Credentials are deleted after terminal scan states.
- Sensitive values are redacted/masked in screenshots/logs where possible.

The scanner should not modify client websites.

It should avoid:

- publish
- save
- update
- delete
- upload
- checkout/payment
- logout
- POST/PUT/PATCH/DELETE unless explicitly safe

### 5.4 Screenshot Capture and Visual Annotation

Implemented:

- Screenshots are captured through Playwright.
- Screenshots are uploaded to object storage.
- Red highlight annotations can be injected through `visual-annotator.ts`.
- It hides some obstructive WordPress/editor popups before screenshots, such as:
  - Gutenberg welcome guide
  - Elementor template library overlays
  - common modal overlays

Still needs improvement:

- Current annotation is not yet final-quality.
- Need better per-feature red boxes and arrows.
- Need stronger image/DOM selection logic for what exactly should be highlighted.

### 5.5 Inventory, Links, and Evidence

Implemented:

- Extracts visible WordPress admin state.
- Extracts screens and target controls.
- Extracts content inventory from admin list tables.
- Extracts links from current pages.
- Records evidence in PostgreSQL.
- Stores screenshots in MinIO/R2.

Important recent fix:

- Inventory and links are now extracted before AI system understanding, not after.
- This means AI can understand content model and product/page examples before guidebook synthesis.

### 5.6 AI Browser Agent

Implemented:

- The worker uses `extractWordPressPageState(page)` to observe:
  - current URL
  - page title
  - admin menus
  - buttons
  - tabs
  - headings
  - table rows
- `decideNextAgentAction(...)` chooses the next action:
  - navigate
  - click
  - type
  - screenshot
  - finish

Current limitation:

- The agent loop is limited and not yet a full deterministic A-to-Z crawler.
- Current maximum is a small number of turns.
- For real complete guidebook coverage, this needs a systematic workflow planner.

### 5.7 AI System Understanding Layer

Implemented in:

```text
lib/ai/system-understanding.ts
```

The system now builds a structured `SiteSystemUnderstanding` object.

It includes:

- `siteName`
- `siteUrl`
- `businessType`
- `detectedComponents`
- `postTypes`
- `commerceMode`
- `contentModel`
- `commerceSignals`
- `workflowSummary`
- `workflows`
- `deduplication`
- `guidebookStrategy`
- `cautionAreas`

Important behavior:

- It groups screenshots into workflows.
- It deduplicates repeated screenshots.
- It builds content model from inventory records.
- It classifies WooCommerce behavior using actual evidence.

Commerce mode options:

```text
none
direct_checkout
catalog_inquiry
unknown_woocommerce
```

Critical rule:

- Do not assume WooCommerce means direct online selling.
- If product pages show `Contact Us`, `WhatsApp`, `Enquiry`, `Request Quote`, or similar CTAs, classify as `catalog_inquiry`.
- Only classify as `direct_checkout` if Add to Cart / Buy Now / checkout evidence exists.

This directly addresses the Fast Bikes case:

- Fast Bikes can have WooCommerce/plugin/product areas.
- But the AI should understand whether products are used for catalogue/contact rather than normal online purchase.

### 5.8 Public Product CTA Inspection

Implemented:

- After admin inventory extraction, the worker inspects up to 3 public product URLs when available.
- It reads visible public page buttons/links/headings.
- It detects CTAs:
  - Add to Cart
  - Buy Now
  - Place Order
  - Cart
  - Checkout
  - Contact Us
  - Contact
  - Enquiry/Inquiry
  - WhatsApp
  - Call Now
  - Request Quote
  - Book Test Ride

This helps the AI understand the actual public/business workflow.

### 5.9 Guidebook Draft Generation

Implemented:

- Guidebook synthesis now receives:
  - automation plan
  - representative deduplicated steps
  - site context
  - site system understanding
- It tells the AI to write from workflows, not individual repeated screenshots.
- It tells the AI not to invent unsupported workflows.
- It tells the AI to describe WooCommerce as catalogue/inquiry if evidence supports that.

Still needs improvement:

- Output needs stronger professional formatting.
- Need richer step-by-step writing.
- Need better section hierarchy.
- Need DOCX/PDF export.
- Need more screenshots/workflow coverage before final guidebook quality is acceptable.

### 5.10 Dashboard

Implemented:

- Guidebook tab.
- Screenshot evidence tab.
- AI action plan tab.
- System Understanding tab.
- Safety/link log tab.
- Download manifest.
- Copy/download markdown.
- Print/save as PDF through browser print.

Important UI fix:

- Dashboard now avoids showing an empty `{}` understanding object as valid system understanding.

## 6. Database Changes

The `scans` table now includes:

```text
automation_plan jsonb
generated_guidebook jsonb
system_understanding jsonb
```

Migration has been run on VPS and passed:

```text
Scan database schema is ready.
```

## 7. Deployment History and Current State

Render was initially used to test deployment because it gives a public URL and service setup.

Render issue:

```text
Memory is critically overloaded. Using 224 MB of 128 MB (175%).
```

Meaning:

- Render free instance is too small for reliable Playwright/Chromium scanning.
- It can be used for basic testing only.
- VPS is better for this project.

Current VPS state:

- Docker Compose stack is running.
- App is accessible at `http://111.90.147.90:3000/`.
- Web and worker rebuilt successfully.
- DB migration passed.
- HTTP health check passed.

Latest VPS verification:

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

## 8. Validation Completed

Local commands run:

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

Note:

- `npm run build` originally failed locally because Next 16 could not parse TypeScript CLI `--showConfig` output in this environment.
- `tsc --showConfig` and `tsc --noEmit` were clean.
- Fixed by setting this in `next.config.ts`:

```ts
experimental: {
  useTypeScriptCli: false,
}
```

After that, Next production build passed locally and on VPS.

## 9. Fast Bikes System Understanding

Fast Bikes observed target domains:

```text
https://fastbikes.five.my/
https://fastbikes.com.my/
```

Observed WordPress admin:

```text
https://fastbikes.five.my/wp-admin/
https://fastbikes.com.my/wp-admin/
```

Observed business:

- Honda motorcycle dealer website.
- Uses WordPress.
- Uses Elementor.
- Uses WooCommerce.
- Uses Advanced Custom Fields.
- Uses Gutenberg.
- Uses custom post types.

Observed/suspected management areas:

- Dashboard
- Posts
- Pages
- Media
- Users
- Comments
- Themes
- Menus
- General Settings
- Plugins
- Elementor templates/pages
- WooCommerce products
- WooCommerce orders
- WooCommerce coupons
- WooCommerce shop/cart/checkout/my account pages
- Custom post type: accessory
- Custom post type: motorcycles
- Custom post type: htslider_slider
- Custom post type: aigpl_gallery

Observed public pages/content:

- Home / Landing
- About us
- Models
- Accessories
- Honda Accessories
- Book test ride
- Brochure
- Careers
- Contact
- FB Wingers
- Insurance
- Privacy Policy
- Terms and Conditions
- Shop
- Cart
- Checkout
- My account
- Refund and Returns Policy

Important understanding:

- The AI must explain product management based on actual public behavior.
- If products are for enquiry/contact, the guidebook should say “manage product catalogue/listings that visitors enquire about”, not “customers buy through cart checkout”.

## 10. Known Issues / Limitations

1. Coverage is not complete A-to-Z yet.

   The AI browser agent is still limited. It needs a stronger deterministic planner that systematically covers all admin menu sections and business workflows.

2. Guidebook quality is not final.

   The guidebook draft exists, but still needs better professional formatting, more complete content, screenshots per section, and export.

3. Screenshot annotations are not final-quality.

   Red boxes exist partially, but feature-level annotation/arrows need improvement.

4. Public product CTA inspection is limited.

   It inspects only up to 3 product public URLs for now.

5. No full DOCX/PDF export yet.

   Browser print works, markdown copy/download works, but professional document generation still needs implementation.

6. WCAG/accessibility audit is not implemented.

   It can be added later using `axe-core` or `@axe-core/playwright`.

7. Render free is not reliable for this workload.

   VPS is preferred.

8. Worktree is dirty.

   Many files are modified/untracked. Do not reset. Preserve existing changes.

## 11. Recommended Next Engineering Step

The next major task should be coverage.

Build a deterministic WordPress workflow planner before relying on AI freeform navigation.

Planner should cover:

- Dashboard
- Pages list
- Add/edit page
- Elementor edit page flow
- Posts list
- Media library
- Menus
- Appearance/customizer
- WooCommerce products
- Product add/edit
- Product categories/tags if visible
- WooCommerce settings
- WooCommerce orders/coupons if present
- Custom post types:
  - motorcycles
  - accessory
  - htslider_slider
  - aigpl_gallery
  - elementor_library
- Forms/contact/test ride pages
- Users as advanced area
- Plugins as developer-only
- Settings as developer-only
- Public product/category pages for checkout vs enquiry classification

Recommended implementation shape:

```text
planner discovers admin menu
├─ create workflow targets from known WordPress routes
├─ create workflow targets from custom post types
├─ create workflow targets from WooCommerce routes
├─ create workflow targets from Elementor/template routes
├─ visit each workflow safely
├─ capture representative screenshot
├─ extract inventory/state/signals
├─ classify workflow
└─ generate guidebook chapters from grouped workflows
```

## 12. MCP / External Tools Recommendation

MCP is not required immediately.

The app needs stronger internal evidence tools first.

Later, MCP can help if we want separate reusable services:

1. WordPress read-only evidence MCP
   - Reads REST API data, post types, plugins, menus, pages, products.

2. Browser evidence MCP
   - Runs browser inspection/click/screenshot tasks.

3. Commerce classifier MCP
   - Classifies direct checkout vs catalogue/enquiry vs booking/lead-gen.

4. Guidebook RAG/memory MCP
   - Stores known patterns for WordPress, WooCommerce, Elementor, ACF, common plugins.

5. Document export MCP
   - Produces DOCX/PDF/HTML with professional formatting.

Do not start MCP before the internal planner/evidence layer is stable.

## 13. Useful Commands

Local:

```bash
cd /home/arjawan/Desktop/guidebook-gen
npm test
npm run lint
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/next build
docker compose up --build
```

VPS:

```bash
cd /root/guidebook-gen
docker compose ps
docker compose logs --tail=60 web worker
docker compose exec -T web npm run db:migrate
curl -I http://127.0.0.1:3000/
```

Deploy from local to VPS:

```bash
rsync -az --delete \
  --exclude='.git' \
  --exclude='node_modules' \
  --exclude='.next' \
  --exclude='tsconfig.tsbuildinfo' \
  --exclude='.env' \
  --exclude='FastBikes-Website-User-Guide.docx' \
  --exclude='docx_dump.txt' \
  --exclude='read_docx.py' \
  --exclude='Samples' \
  ./ root@111.90.147.90:/root/guidebook-gen/
```

Then on VPS:

```bash
cd /root/guidebook-gen
docker compose build web worker
docker compose up -d
docker compose exec -T web npm run db:migrate
```

Do not put the SSH password in documentation or git.

## 14. Current Worktree Notes

Current local worktree has many modified/untracked files.

Do not run destructive git commands such as:

```bash
git reset --hard
git checkout -- .
```

unless the user explicitly asks.

Known untracked/generated/local files include:

```text
FastBikes-Website-User-Guide.docx
Samples/
docx_dump.txt
read_docx.py
```

These should not be deployed or committed unless intentionally needed.

## 15. Continuation Instructions for a New Chat

If continuing from another chat, start with:

1. Read this file.
2. Read `PROJECT_HANDOFF.md`.
3. Read `WORDPRESS_SYSTEM_UNDERSTANDING.md`.
4. Run:

   ```bash
   git status --short
   ```

5. Do not reset or delete existing changes.
6. Confirm app health:

   ```bash
   curl -I http://111.90.147.90:3000/
   ```

7. Next recommended task:

   Build the deterministic workflow planner for full A-to-Z WordPress coverage.

