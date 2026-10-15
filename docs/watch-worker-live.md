# Watch the worker live (headed Chromium on your machine)

The staging VPS has no display, so the worker there always runs headless.
To WATCH a scan drive the real Elementor editor, run the worker locally
(you have a screen) pointed at the staging queue, with `HEADED=1`.

All browser launches (`run-scan.ts`, `recapture.ts`, `authenticate.ts`) honor
`browserHeadless()` from `lib/scans/config.ts`: headed only when `HEADED=1`,
headless everywhere else. Staging behavior is unchanged.

## One-time setup

1. Local Chromium is already installed (`chromium-1234`, `DISPLAY=:0`). If it
   ever goes missing: `npx playwright install chromium`.
2. Staging `postgres`/`redis`/`minio` publish no public ports, so tunnel them:
   ```sh
   ssh -L 54321:postgres:5432 -L 63790:redis:6379 -L 9000:minio:9000 guidebook-staging -N
   ```
   (Local ports avoid clashing with anything you run locally.)
3. Create `.env.headed` locally (never commit). Copy values from the staging
   `.env` (`ssh guidebook-staging 'grep -E "^(DATABASE_URL|REDIS_URL|S3_|SCAN_|GUIDEBOOK_|LLM_|GEMINI_|GROQ_)" ~/guidebook-gen/.env'` will list the names;
   copy the secrets over), then repoint at the tunnels:
   ```sh
   DATABASE_URL=postgres://guidebook:<pw>@localhost:54321/guidebook
   DATABASE_SSL=false
   REDIS_URL=redis://localhost:63790
   S3_ENDPOINT=http://localhost:9000
   S3_PUBLIC_ENDPOINT=http://localhost:9000
   # ... plus S3_BUCKET, S3 keys, SCAN_ENCRYPTION_KEY (decrypts site logins),
   # GUIDEBOOK_SECTION_SCOPE=guide, LLM_* / GEMINI_* / GROQ_* as on staging
   HEADED=1
   ```

## Demo run

1. Make sure no scan is running (dashboard, or DB check for
   `status='running'`). Two workers must never share the queue.
2. Pause the staging worker (leave web/postgres/redis/minio up):
   `ssh guidebook-staging 'cd ~/guidebook-gen && docker compose stop worker'`
3. Start tunnels (see above), then locally:
   ```sh
   set -a; source .env.headed; set +a
   HEADED=1 npm run worker
   ```
   Expect: `WordPress evidence worker listening on wordpress-evidence-scans.`
4. Trigger the scan from the dashboard as usual. A Chromium window opens on
   your screen — do not touch its mouse/keyboard; watch only. Follow along in
   the terminal via the `[section-3-elementor-*]` log lines.
5. When done: Ctrl+C the local worker, then unpause staging:
   `ssh guidebook-staging 'cd ~/guidebook-gen && docker compose start worker'`
   and confirm `listening...` in `docker logs guidebook-gen-worker-1`.

## Rules

- Never run local + staging workers together (double-claimed jobs corrupt scans).
- Headed runs are for watching/debugging only; real client scans stay on staging.
- The headed window slows timing slightly; flakes seen only while headed are
  usually watcher effects, not product bugs — confirm headless before filing.
