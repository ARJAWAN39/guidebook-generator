# Field Lessons — self-learning log for this repo

Read this before touching `lib/sections/*`, `lib/scans/*`, or figure serving.
Append a dated entry whenever a fresh failure mode is diagnosed on a real
scan, with the scan id and the exact log line as evidence. Facts beat memory:
re-check cheaply instead of assuming a lesson still holds.

Standing deploy routine (every change): `tsc --noEmit --skipLibCheck` +
`vitest run` (72 tests) → commit + push `main` → `git archive HEAD |
ssh guidebook-staging tar -x -C ~/guidebook-gen` → rebuild
(`up -d --build web worker` for shared code, `restart worker` for
worker-only lib changes with no running scan) → verify worker `listening`,
web `Ready`, zero `running` rows. Worker mounts the repo live, so it needs a
restart to pick up code; web bakes code into its image, so it needs a rebuild.

## Capture (prepare)

- 2026-10-14 — Choose Image is a div, not a button
  (`div.elementor-control-media__replace`). `button:has-text('Choose Image')`
  is invisible forever on this Elementor. Always probe the div first.
  Log signature: `choose-image visible=false via=button`.
- 2026-10-14 — Clicking a banner headline selects the headline (H6), never
  the section. Sample click points with `elementFromPoint`; skip points whose
  top element is text; verify `selected=section/container` + panel title.
- 2026-10-15 — Header/footer-template buttons need a document switch first.
  Get A Quote lives in the Header-Ejaj document, not the page: clicking from
  the page editor selects nothing. Skip header/footer candidates
  (`data-elementor-type="header|footer"`, `header`, theme locations) and
  prefer in-page buttons (Get Started style); log `skipped-header` /
  `only header-template buttons`. If only header buttons exist, fail loud.
- 2026-10-15 — Sticky-header controls hide under `DIV.elementor-document-handle`.
  Check the top element per candidate point, skip covered ones, retry; DOM
  `.click()` is acceptable ONLY through Elementor chrome, never real content.
- 2026-10-15 — Screenshots prove pixels, finders query DOM: the two can
  disagree (content outside the probed frame, late-streaming labels). Hunt
  both DOMs (preview iframe, then canvas-scoped main document), keep
  size-only candidates, re-read labels late, and prove with elementFromPoint
  before clicking: see it, prove it, click it.
- 2026-10-14 — Every scan step loads a fresh page, so every step must select
  for itself. Never assume selection carries over from a previous step.
- 2026-10-14 — Gate on the side panel, not just the canvas. `#elementor-panel`
  + header title load separately; acting early clicks nothing.
  Log: `panel ready=true/false`.
- 2026-10-14 — Scroll the canvas top-to-bottom before searching: below-fold
  photos are lazy and sizeless until rendered. Then scroll the target into
  view and poll until its rect stops moving (`settled left=…`).
- 2026-10-14 — Never hardcode site words (VIEW PRODUCTS vs Get A Quote).
  Enumerate candidates live (label + href + rect), score CTA-likeness, log the
  table, print the winner's real label in headings via annotate labels.

## Annotate

- 2026-10-14 — Box what was actually selected (largest Image widget, panel
  input), never a fallback stranger. Prefer panel-scoped queries
  (`#elementor-panel input`); a missing target fails loud (`count: 0`) instead
  of boxing admin-bar lookalikes.
- 2026-10-14 — The Structure/navigator X is icon-only (no text). Match by
  aria-label/title/class/icon + an ancestor containing "Structure".
- 2026-10-14 — Always draw the arrow, even for giant/tiny boxes (clamped
  fallback placement). Reject fully off-screen boxes with a reason.
- 2026-10-14 — Layout shifts after measuring: re-check the target before
  capture and redraw once on drift (`box drifted Npx, redrawing`).

## Figures and serving

- 2026-10-14 — A broken figure is diagnosed bytes → key → auth, in that order:
  MinIO object valid? `scan_screens` key present? session/owner cookie sent?
- 2026-10-14 — Uploads can land minutes after "completed". Screens-route
  errors are `no-store`; the dashboard retries a dead image 3× before showing
  the missing note. Never cache a transient 404.
- 2026-10-14 — Re-Generate resynthesizes from STORED photos and STORED words
  by design. Judge fixes only on fresh (New Guidebook) scans.

## Scan ops (VPS)

- Staging cannot `git pull` (deploy key denied): deploy = `git archive`.
  VPS `git log` is stale; the working tree is truth.
- SSH tunnel targets resolve on the VPS host, NOT inside Docker networks:
  use VPS-localhost ports (publish loopback-only ports in compose for
  postgres/redis), never service names. TCP-accept proves nothing — verify
  with a real protocol ping (Redis PING) before starting work.
- Swap is nearly full and the rasterizer stalls under pressure: screenshot IPC
  timeouts and slow panel loads are environmental, not code bugs. Retry and
  gate; do not "fix" timing with longer blind sleeps.
- A `queued` job with an idle `listening` worker means the worker's queue
  connection went deaf (not a code bug): restart the worker and it picks the
  job up immediately. Check wait/active list lengths, not just the log line.
- No `running` rows + empty BullMQ wait/active = actually finished. Dashboard
  progress bars lag; trust the DB, not the percentage.
- Cancel must land mid-step, not just between steps: check the flag after
  prepare and before capture too, and always answer the button (pending
  state, rejection error). A silent click reads as a broken button.
- One browser, one tab: login happens on the scan's own page, probes run
  sequential in-place navigations, all capture lanes share that single page
  fully serial (editor first, then stateless). No second browser, no per-step
  pages. Slower wall clock, far fewer renderer processes and a calm headed
  view. Recapture keeps its own browser (separate job).
- Browser code must be FLAT: never put a named helper function inside a
  `page.evaluate`/`frame.evaluate` body — tsx wraps it in `__name(...)`,
  which does not exist in the browser, so every call throws
  `__name is not defined`. Inline the logic; the error-print on hunts catches
  any regression loudly. Proven by direct repro, not by guessing.
- Headed-only Chrome noise (password-save bubble) is suppressed at launch;
  a spinner-past-60s editor gets one reload rescue, then fails loud.
  Uncaught page exceptions land in findings as page_error.

## Elementor canvas chain (2026-10-17)

- Element toolbars (`+` Add Container / drag / `x`) are `display:none` until
  their host element hovers. Hover the host with a raw `page.mouse.move` to
  `boundingBox()` coords, then match the handle with `:visible` —
  `locator.hover()` times out on those animated overlay handles.
- Clicking `+` (Add Container) inserts a fresh container at the top with a
  quick-add row whose buttons ARE
  `button.elementor-add-section-area-button` (aria "Add New Container").
  The same strip buttons also live at the very bottom of the document, so
  always pick the in-viewport copy (`boundingBox`, not `.first()` blind).
- The layout question (`.e-con-select-type`) and its 18 structure tiles
  (`button.e-con-preset`) are pre-rendered hidden at boot; only rect checks
  tell open from closed. The tiles animate in, so `locator.click()` times
  out — use `boundingBox()` + `page.mouse.click` for them too.
- Guide figures show the element to click in its natural state, so the el6
  prepare applies the EARLIER clicks and only hovers its own target.
- Do not try to READ how far the chain is (stage markers): a page's own
  hidden marker buttons with real rects fooled that (field check 2026-10-17,
  earthenchem: steps 2-4 captured nothing). Playwright's `isVisible` also
  counts `opacity:0` as visible. Instead every step ensures its own target
  exists - a flat evaluate that walks up to 6 ancestors checking
  display/visibility/opacity - and builds the missing earlier state only
  when needed, with `data-el6-seen` marks to tell new nodes from saved ones.
- Fresh container (from the `+` handle) vs saved empty container: the fresh
  one shows the quick-add row, a saved one shows a single
  `div.elementor-first-add` "+" placeholder. A "first visible +" check would
  box the saved placeholder, so the column check requires a NEW icon created
  after the structure tile click.
- The prepare stamps its exact target node (`data-el6-target="<step>"`) and
  the annotate boxes that stamp first (fallback: the same selection rules),
  so the red box can never land on a different element than the hover.
- If it still cannot find a target, the prepare writes a loud
  `[section-3-elementor-6:prepare:<step>] <reason>` line and the annotate
  records zero - never fake evidence.

## Elementor context menu & duplicate (2026-10-18)

- Elementor's right-click menu renders in the OUTER editor page, not in the
  preview iframe, with its top-left at the click point in page
  coordinates. The Duplicate row is
  `.elementor-context-menu-list__item-duplicate`. The dialog node stays in
  the DOM at 0x0 after closing, so match only a visible menu node.
- The menu targets the element under the cursor. Right-clicking child
  content opens the child's menu and duplicates THAT child (an inner content
  container lands beside itself inside the section). Hit-test candidate
  points and require the closest `.elementor-element` to be the section
  itself; the section's own top padding is the reliable band.
- Duplicating a top-level container inserts a sibling directly below it with
  a brand-new data-id. Snapshot top-level ids before the click and wait for
  the new id (an id diff, not DOM order).
- The last figure shows the twin: scroll it so its top sits ~110px below the
  canvas top, leaving the original's bottom edge above the box while the
  whole copy stays in frame.
- A plain click on a container's top background strip selects nothing in this
  build, but the context menu still targets the section, so the duplicate
  flow never depends on a selection.
- Skip saved empty containers (`e-empty`) and blocks under ~160px tall when
  picking "the section to duplicate"; they read as placeholders, not content.

## Elementor save menu (2026-10-18)

- Elementor v4 uses an MUI top bar. The main save button's text is
  `Publish` or `Update` — never describe it by color: this site's primary
  button renders pink, not green.
- `button[aria-label="Save Options"]` is the 40x48 chevron directly right of
  the main button. It opens a `[role="menu"]` with `Save Draft`,
  `Save as Template`, `View Page`, and `View as Markdown`.
- The popover animates and React remounts its rows after the transition, so
  a `data-el8-target` set immediately after opening is lost. Wait for the
  row rect to stay the same for two polls, then tag; annotate also falls
  back to the visible `Save Draft` menuitem if the tag vanished.
- Escape closes the menu. The chapter never clicks Save Draft; the figure is
  a pre-click box and restore closes the menu. The reload-to-discard advice
  is text, because browser chrome is not an Elementor element.
- Boxes at the viewport edge are clamped to the screenshot bounds; the
  Save Options chevron sits flush at x=1400 of 1440.
- Final Chapter 13 scan `40885644` (2026-10-20) captured 3/3 figures in
  about 4 minutes, 0 missing, 0 failed links, quality gate 95. The main
  button read "Publish" because page 24 is not live; the Save Options arrow
  opened the menu and Save Draft was tagged but never clicked. Two
  unapproved AJAX POSTs were blocked by the browser guard, so no save or
  publish reached WordPress.

## Elementor History panel (2026-10-18)

- History is an exclusive LEFT-panel mode, not a right drawer. The top-bar
  control is `header button[aria-label="History"]` (34x34 at x=301) and
  highlights while open. The panel title becomes "History"; its tabs are
  `button.elementor-panel-navigation-tab` Actions/Revisions at y=96.
- The History button does NOT toggle the panel closed on a second click, and
  Escape does not close it. The reliable exit is the top-bar
  `header button[aria-label="Add Element"]`, which switches the left panel
  back to Elements without inserting anything. Use that in restore and
  verify the title leaves "History".
- History opens on Actions. A fresh editing session shows "No History Yet";
  this is the honest pane for the Actions figure. Never make an edit just to
  populate it.
- Revisions already has saved versions. Selecting a row only previews it;
  Apply/Discard changes the page, so this chapter clicks neither. The
  Revisions figure is captured with Actions still active, boxing the tab
  pre-click.
- After opening History the pointer rests on its button and a native
  "History" tooltip bakes into the shot. Park the mouse in empty top-bar
  space (x=1050, y=24) and wait before capture. The Actions arrow is kept
  short and left of center so it clears the empty-state text/illustration;
  the History/Revisions arrows sit to the right of their targets.

## Blog Posts chapter (2026-10-18)

- The WordPress Posts submenu is a **hover menu**: the All Posts row is
  `#menu-posts .wp-submenu a[href='edit.php']`, while Add Post is the
  `.page-title-action` on `edit.php`, labelled "Add Post". The old dashboard
  "Posts" promo card is not used.
- One temporary auto-draft is enough for the whole chapter. It is created by
  clicking Add Post only after the pre-click Add Post figure, normalized from
  `post-new.php` to `post.php?post=<id>&action=edit` so every bar reads
  "Auto Draft", and never saved, published, typed into, or listed. The scan
  leaves it for WordPress's own auto-draft cleanup. Scan `c4b6b0b4` used auto-
  draft 583; `cde117b6` reused 584 across all six editor figures.
- The block editor's beforeunload dialog must be accepted. Playwright's
  default dismiss cancels the navigation and strands the next step on the
  editor. Install a page dialog handler that accepts only `beforeunload`.
- `button[aria-label="Settings"]` is the exact Post-sidebar control. Never
  match by `aria-label*="Settings"`: Astra also exposes "Astra Settings".
  The button is a toggle; the chapter closes it for the Post Settings figure
  (an up-arrow from the canvas), then opens it for Categories.
- Categories and Tags are collapsed `button.components-panel__body-toggle`
  rows. Collapse Categories for its pre-click shot; open Categories and
  collapse Tags for the Tags shot. Scroll the target to the sidebar's center
  with `scrollIntoView({block:"center"})`, not a blind `scrollTop`.
- Hide only unrelated chrome in DOM: Astra's `.ast-pro-upgrade-cta-wrapper`
  plus its empty row, the LiteSpeed side meta box, the Elementor AI row
  (`.e-featured-image-ai`), and the meta-box footer. The bottom "Meta Boxes"
  bar can remount late; it is harmless natural chrome and is not part of the
  target. The screenshots stay 1440x1000 with one red box and one arrow.
- Mask the admin account menu, the **All Posts author link only** (the link
  can be an email; masking the whole `.column-author` cell leaves a huge gray
  block), and the editor Author row. The post's author value is not content.
- Editor plan steps keep `urlPath: "edit.php"` so the runner starts from the
  list, but the screenshot is in `post.php`. Add
  `prepareBeforeAnalysis: true` and run the section owner's prepare before
  `analyzeScreen`; otherwise evidence metadata says every editor step is the
  All Posts list even though the pixels show the editor. Scan `cde117b6`
  verified the fix: screen URLs became `post.php?action=edit&post=584` and
  headings/fields came from the editor.
- Scan `c4b6b0b4` captured 8/8 figures in ~7 min, 0 skipped actions; scan
  `cde117b6` repeated 8/8 with the pre-analysis prepare. Both completed with
  one temporary draft and no POST/save/publish. The quality reviewer flags
  missing publishing/preview and cache guidance on a blog-only guide, so the
  renderer now closes with a plain "Before you publish" paragraph: preview,
  Save draft, Publish, check the live post, and purge LiteSpeed Cache (or the
  site's caching plugin) if changes do not appear.

## Guide summary and web image (2026-10-18)

- The synthesizer and planner both hardcoded a stale cover/plan summary
  (`welcome, control room, entry, editor, panel, navigator, responsive`) even
  when `GUIDE_SECTIONS` held only Blog Posts. That text is rendered on the
  guidebook cover and the AI Action Plan tab. Both now derive the summary from
  the titles of the sections that have `renderGuide`, so a one-chapter scan
  says "Blog Posts" instead of an unrelated chapter list.
- The web image build stalled for >20 minutes at `Running TypeScript`. The
  repo had no `.dockerignore`, so `COPY . .` overwrote the image's `node_modules`
  with the local tree and also copied the local `.next` and Chromium `.cache`.
  Adding `.dockerignore` (node_modules, .next, .cache, .git, tsbuildinfo, local
  guidebooks) cut the build context from ~283 MB to ~41 MB and the same build
  finished in 263 s. Rebuild web after renderer/API changes; worker-only lib
  changes still need only a restart because the repo is mounted.
- The quality reviewer flags the six editor-panel figures as "repeated
  screenshots" and asks for one consolidated representative image. That
  conflicts with the handover format: every step must show its own pre-click
  target. Keep the separate figures; explain the reviewer mismatch rather than
  collapsing the chapter. The same reviewer also asks for warnings about
  Plugins/Themes/Users/Settings while reviewing this Blog Posts-only scan;
  those belong to their own chapters in the assembled guide.

## Resynthesis matching and figure URLs (2026-10-18)

- `resynthesize` prepends the two frontend entry steps via
  `ensureFrontendSteps`. One of those steps has the whole site as its
  `urlPath`, so the old matcher's `screen.url.includes(ps.urlPath)` bound every
  admin screenshot to the frontend step before the blog steps were considered.
  The blog slot then rendered headings with no figures. Match an exact screen
  title first, and only fall back to a non-empty URL; `plan-match.ts` now does
  this and has tests for All Posts vs Add Post sharing `edit.php`. Scan
  `1dc0c985` resynthesized 8/8 figures after the fix.
- Do not prepend `request.url`'s origin to figure URLs in the web routes. Next
  behind the staging proxy reports `http://localhost:3000`; absolute links
  pointed the browser at the reviewer's own machine. Use the public-relative
  `screenshotApiUrl` instead. The GET snapshot route now returns relative
  `screenshotUrl` values too, so the screenshot grid and guide figures both
  resolve against the app origin.
- `refreshGuidebookImageUrls` must extract the **final**
  `scans/<id>/screens/<file>` segment. A greedy match starting at
  `/api/scans/<id>/screens/` treated the API prefix as part of the storage key
  and added another prefix on every refresh (`.../screens/scans/.../screens/scans/...`).
  The key regex is now anchored to the end and a test covers the nested URL.
- Resynthesis is text/screenshot re-rendering, not a new quality review: the
  stored `qualityReport` becomes null. The worker's fresh scan remains the
  source of the visual-review counts; use resynthesis only for renderer/text
  fixes (this pass used it for the cover summary and figure wiring).

## Media chapter (2026-10-18)

- Media is read-only: the scan navigates `upload.php` and `media-new.php`,
  opens one existing image's Attachment details modal for the Edit Image
  figure, and stops. It never clicks Select Files, uploads, crops/edits,
  saves, or deletes. Final scan `f65d77e8` captured 7/7 figures in 187 s,
  0 skipped, 0 failed links, 1440x1000 each; the restore log confirms the
  modal was closed with "no file changed".
- Target discovery on gx (WordPress 7.1.3, Astra), from a read-only inventory:
  - The page-title button is `a.page-title-action` "Add Media File", not
    "Add New"; the uploader file picker is `#plupload-browse-button`.
  - The List/Grid switch is one `.view-switch` group: box the group to keep
    the one-box/one-arrow rule.
  - Search is `#media-search-input`; the first image tile is
    `.attachments .attachment` with an uploads-src image, and its modal
    exposes `button.edit-attachment` for images only.
  - Mask the author link (`.attachment-info .uploaded-by a`), not the whole
    row, and mask `#wp-admin-bar-my-account`. Hide the Image Optimizer CTA
    (`.notice.e-notice--cta`) and both Elementor AI buttons
    ("Generate with Elementor AI", `#e-image-ai-attachment-details`).
- The Library entry target is `#menu-media > a` (top-level Media), not the
  Library submenu row. Hiding the CTA moves the grid up to the submenu's
  height, where a right-side pointer overlapped the first media tile; the
  top-level row keeps the pointer in the blank header band.
- Vertical compact arrows first shipped with a zero-length shaft: with
  `ah = 20`, the line ended at `ah - 18` (= 2), the same as its start, so only
  the head rendered. End the shaft at `ah - 10` and put the head base there.
  The local pre-scan screenshot check caught this before the real scan.
- The first staging scan `032f92cc` captured all 7 labelled screens but stored
  only 2 guide figures. `run-scan.ts` was passing the deduplicated
  `representativeSteps` to `synthesizeGuidebook`; `dedupeExecutedSteps` maps
  every `upload.php` step to the constant workflow key `media.library`, so the
  five media-library steps collapsed into one. Guide synthesis now receives
  the full `executedSteps` (dedupe stays for understanding/quality) and
  `capturedWorkflows` counts every successful step. `guide.test.ts` pins the
  trap: five `upload.php` steps dedupe to two representatives, yet the chapter
  must still render seven figures. Final scan `f65d77e8` rendered 7/7.
- The chapter closes with "Before you upload", "After you upload or change a
  file" (live check plus cache clear), "Before you delete or edit" (Delete
  permanently removes the file everywhere), and "Stay in your lane" (plugins,
  themes, users, settings are not upload fixes). The quality reviewer still
  flags a chapter-only scan for missing WordPress basics and calls the
  per-step figures duplicates; that is the standing chapter-by-chapter
  format, not a renderer regression.

## Chapters 1–3 restructure (2026-10-20)

- Chapter order is now 1. Getting Started, Access & Safety → 2. WordPress
  Dashboard & Navigation → 3. Pages & Content. Chapter 1 owns the only login
  figure (`#loginform`); Chapter 2 owns two dashboard figures
  (`#adminmenu`, then `#wpadminbar`); Chapter 3 owns Add Page
  (`a.page-title-action`), the row link (`#the-list a[href*="action=elementor"]`),
  and the live-site button. Accepted scan `502f0ebc-66e6-44d6-985f-f6d688327eaa`
  captured 6/6, quality 98, zero partial reasons, zero visible emails.
  It superseded `ed357262` after the login list order was corrected.
- PII: the Pages list exposes the admin email in the Author column. Masking
  `.column-email` was not enough. Add `.column-author a` in both `run-scan.ts`
  and `recapture.ts`. The first restructure scan (`055417be`) showed the email
  in Figures 3.1/3.2; `ed357262` shows grey author cells only.
- Full-width targets touch the viewport edges. For `#wpadminbar` the old
  `rect.top - 2` / `rect.left - 2` box put the top, left and right borders
  outside the image, leaving a single red line. Clamp the box inside a 2px
  inset so all four edges are visible. The first scan's toolbar figure
  (`055417be` step-3) shows the clipped line; `ed357262` step-3 shows the full
  box.
- Text-aware arrow placement must test glyph rectangles, not the hit
  element's direct text. A full-width `H1` made every point in the header look
  like text, so the toolbar arrow fell back to the sidebar. Use
  `TreeWalker` + `Range.getClientRects()` per text node, and add below-center
  bases for targets wider than 60% of the viewport. The final toolbar arrow
  sits in the blank header band between the H1 and Screen Options.
- On gx the Pages button is "Add Page", not "Add New Page". Use the actual
  label and mention the alternate in prose; the scan's `a.page-title-action`
  caption is "All Pages Directory with Add Page".
- Prefer the Home row for the row-link figure. The first row is
  "404 — Elementor", which is a poor example for clients. The annotator now
  prefers a row whose title starts with "Home", then falls back to the first
  Elementor row. Final Figure 3.2 boxes Home's "Edit with Elementor" link.
- Quality review must receive the same evidence synthesis renders. It was
  receiving `representativeSteps`, so the two dashboard figures deduped into
  one and the reviewer reported "References image file step-3.png which was
  deduplicated and is missing from the accepted screenshot evidence list."
  Pass full `executedSteps` to `reviewGuidebookQuality`.
- The reviewer prompt also sliced the guide at 10,000 chars, cutting mid-
  sentence and producing a false "text cuts off abruptly" blocker. Send the
  full text up to 30,000 chars, otherwise cut at a marked boundary. Tell the
  reviewer that same-page split-target figures are intentional and that
  cross-chapter references are normal in a chapter-scoped draft. Scan
  `79198f57` reported both false blockers; `ed357262` passed with score 98 and
  no blockers or warnings. The accepted `502f0ebc` scan re-ran after the
  Chapter 1 login-step order fix and still passed at 98.
- Staging was restored to `[mediaSection]` after the Chapter 1–3 scan, and
  the three superseded scans plus their screenshot prefixes were deleted.

## Menus capture and quality false pass (2026-10-21)

- earthenchem scan `df15086f-b00c-45c0-8e80-e1e6b4ec3a77` returned 10/10
  figures and quality 98, but Figure 17.2 was invalid. The red box covered the
  sticky **Save Menu** footer and only a sliver of the list; the arrow pointed
  at that clipped box. A high quality score is not proof that the target is
  in frame. Always inspect the Figure 17.2 pixels on a fresh site.
- Root cause on earthenchem: three direct-child notices (Hide My Site,
  ElementsKit Lite, Astra) added 367px. `#menu-to-edit` started at y=908
  while the sticky `#nav-menu-footer` started at y=940, so the list was both
  below the fold and under the footer. `prepareMenusStep` tagged it without
  scrolling, and the annotator clipped the box to the viewport.
- Fix: hide only direct-child page notices
  (`.wrap > .notice/.updated`, `#wpbody-content > .notice/.updated`) and keep
  `.notice-error` plus in-panel warnings such as the ElementsKit mega-menu
  note. Scroll every tagged target with 72px top and 16px footer clearance.
  Do not draw a box if the target still crosses the footer or viewport; log
  the real top/bottom/safeBottom instead.
- The menu list has only a 22px gap before the second **Bulk Select** row on
  both gx and earthenchem. A 16px below arrow plus a 4px gap fits exactly;
  keep gx's below pointer and avoid touching the control. Direct Playwright
  checks on earthenchem and gx drew one box on all ten steps, with top notices
  hidden and no menu changes.


## Editor lock, renderer stall, and a repairable book (2026-10-22)

- gx scan `a44a2a02` failed with "2 of 83 planned core figures have no
  usable screenshot" (el7-verify-copy, el8-publish-states). The worker log
  showed `annotate=25221ms shot=92465ms` and `annotate=92526ms shot=45892ms`
  against a normal 2-8s / 1-3s, plus "Elementor visual builder gave up
  loading (visible Can't-Edit notice)". The same steps captured fine in the
  previous scan (3115adda), so this was a stall, not a broken selector.
- Elementor's **"Can't Edit? / Safe Mode"** screen means the post lock is
  still held (Elementor frees it after about a minute). The editor never
  boots, the annotation waits ~90s for a button that cannot appear, and the
  screenshot then times out. Detect the state (`classifyEditorState`),
  wait the lock out, reload once, and fail fast if it is still locked —
  never spend minutes on a page that will not render.
- A 92-second screenshot is the host swapping: the staging box had 8 GB RAM
  and a 1 GB swap file that was 100% full (1019.5/1024 MiB). The scan
  profile now records memory and swap so the cause is visible in the
  findings. Growing swap is a host-level fix; the code only has to survive
  the stall.
- A failed capture must not poison the next step: rescue it in place
  (reload → prepare → annotate → capture). The prepare re-creates the state
  the figure shows (el7 duplicates the section again), so the rescued
  picture stays truthful.
- A missing figure is not always permanent. Classify the exclusion reason:
  transient (screenshot timeout, locked editor) → retry the scan; permanent
  (wrong page, blocked access) → fail now. When the retries are used up,
  keep the book and end the scan as `partial` with the reason, so the
  operator can recapture the few missing figures and regenerate instead of
  waiting for a whole new scan.
- Optional, capability-gated modules need their own capture owner. A
  plugin screen (a React app, a custom settings page) has no `#wpbody-content
  h1`, so the generic annotator drew zero boxes and the step was refused.
  The owner waits for the screen to render and then points at the heading,
  the main panel, or the admin menu entry for the page.

## The swap on this host is not real (2026-10-22)

- `/proc/swaps` lists `/dev/null` as a 1 GB swap partition; `swapon --show`
  says "not a valid swap partition". There is no swap file on disk, no
  `/swapfile`, no fstab entry and no swap unit — the platform hands the guest
  a null swap sink and the kernel is told it has 1 GB of headroom.
- `swapoff -a` fails with "Not superuser" and `vm.swappiness` is read-only
  (`/proc/sys/vm/swappiness`, mode r--r--r--; a direct write is denied), so
  neither the swap nor the swappiness can be changed from inside the guest.
  Both are platform-level settings: ask whoever owns the VPS.
- Consequence: the kernel evicts live pages into a hole when the host gets
  tight, which is a plausible cause of the stalled renderer (see the entry
  above). The scan is the heaviest thing on the box, so keep its footprint
  small instead of relying on the kernel to sort it out.
- The scan now: checks memory before it starts (`scan_preflight` finding),
  caps the renderer heap (`--js-flags=--max-old-space-size=512`), switches off
  the browser's background services, and records memory with the scan profile.
  `scripts/pause-neighbour-stacks.sh` can pause other people's stacks for the
  duration of a run, but only with an explicit allow-list.
- `SCAN_BROWSER_CONCURRENCY` was dead: `crawlerConcurrency()` was never
  called, and the scan has always run exactly one browser with one tab. The
  setting is gone so nobody chases a phantom second Chromium.

## Pausing our own stacks around a scan (2026-10-22)

- `uptime-kuma` is ours (we built it) and may be paused for the length of a
  scan: it holds 120-130 MB on a shared box and it is the service most
  likely to be disturbed by a heavy scan anyway. `autoqc-staging` belongs to
  another developer: never stopped, never allow-listed.
- `scripts/pause-neighbour-stacks.sh` enforces that in code, not in a README:
  any name starting with `autoqc` or `guidebook-gen` is refused even if it
  is allow-listed, the pause needs `--yes`, and every pause carries a TTL
  (`--ttl 90`) after which the script brings the container back itself. A
  forgotten pause therefore cannot leave monitoring down.
  ```
  NEIGHBOUR_CONTAINERS="uptime-kuma" ./scripts/pause-neighbour-stacks.sh start --yes --ttl 90
  # ... run the scan ...
  ./scripts/pause-neighbour-stacks.sh stop
  ```
- The self-resume is a detached `nohup setsid` process, and the state file
  (`/tmp/guidebook-paused-containers.tsv`) records the container, the expiry
  and the resume PID. Two bugs found while testing it on the box: the
  scheduled resume passed `--auto` but the script compared against `auto`,
  so it killed its own process group before it could clear the state file.
  The auto path now never signals its own PID or PPID.
- The worker container has no Docker socket (only the web service has it, for
  worker restarts), and it should stay that way: giving the scan runner
  root-equivalent Docker access to a shared host to save 120 MB is the wrong
  trade. The pause stays a deliberate manual step.
