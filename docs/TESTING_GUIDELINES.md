# Testing Safety Guidelines (Non-Negotiable)

Every scan runs against live client WordPress sites. These rules protect those
sites. They are enforced in code, not just documented — see the enforcement
points below.

## 1. Read-only, always

- The scanner logs in, navigates, screenshots, and logs out. It never
  publishes, saves, uploads, deletes, updates settings, checks out, or
  submits form data.
- All `PUT`, `PATCH`, `DELETE`, and unapproved `POST` requests are aborted
  by the browser guards (`lib/scans/browser-guards.ts` → `isBlockedRequest`
  in `lib/scans/action-classifier.ts`). Blocked attempts are logged as
  `blocked_request` findings, visible in the scan's Safety Log tab.

## 2. `wp-config.php` and site code are never touched

- The scanner has no filesystem, SSH, FTP, or database access to client
  servers — only the WordPress admin UI over HTTPS. `wp-config.php` has no
  admin UI and therefore cannot be reached, viewed, or modified by any scan.
- The closest UI surface to site code — the Plugin and Theme file editors
  (`plugin-editor.php`, `theme-editor.php`) — is blocked for **all** request
  methods, including plain GET viewing. Any attempt is aborted and logged.
- The automation planner is explicitly instructed never to plan such steps
  (`SAFETY RULES` in `lib/ai/planner.ts`).

## 3. Credentials are short-lived

- Temporary WordPress accounts are used for login, encrypted into object
  storage, referenced opaquely, and **deleted when the scan completes**.
  Evidence screenshots are retained for 30 days, then swept.
- Do not commit real passwords to the repository. Rotate any credential
  that has ever appeared in chat logs, screenshots, or git history.

## 4. How to verify after any scan

1. Open the scan → **Safety Log** tab: expect zero `blocked_request` rows
   for code editors, and no `step_failed` rows.
2. Open the **Annotated Screenshots** tab: every shot should show content
   screens (dashboards, lists, editors) — never a file editor, settings
   save, or publish confirmation.
3. If a guidebook section shows a `Screenshot missing` note, its cause is
   named in the findings log (`screenshot_excluded`,
   `visual_evidence_rejected`, `step_failed`) — investigate before rescanning.
