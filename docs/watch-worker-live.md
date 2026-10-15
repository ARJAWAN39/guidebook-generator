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
2. Staging `postgres`/`redis` publish loopback-only ports for this
   (`compose.yaml`), so tunnel them via VPS-localhost:
   ```sh
   ssh -L 54321:localhost:55432 -L 63790:localhost:56379 -L 9000:localhost:9002 guidebook-staging -N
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

## Demo run (one command)

```sh
npm run watch
```

That single command does everything below automatically: refuses if a scan
is running, stops the staging worker, opens the tunnels, verifies Chromium
and `DISPLAY`, runs the worker headed, and on exit (even Ctrl+C) kills the
tunnels and starts the staging worker back (verifying `listening`). Trigger
the scan from the dashboard once it prints "listening", then hands off —
watch Chromium plus the `[section-3-elementor-*]` log lines.

One-time setup first: create `.env.headed` (git-ignored, never commit) per
the previous section. Without it, `npm run watch` stops at preflight and
tells you so. The manual steps that follow are the fallback if the script
ever needs bypassing.

## Rules

- Never run local + staging workers together (double-claimed jobs corrupt scans).
- Headed runs are for watching/debugging only; real client scans stay on staging.
- The headed window slows timing slightly; flakes seen only while headed are
  usually watcher effects, not product bugs — confirm headless before filing.
