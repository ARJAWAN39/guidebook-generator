import type { PlanStep } from "./planner";

export interface KnownMistakeEntry {
  id: string;
  stepPatterns: string[];
  title: string;
  symptom: string;
  rootCause: string;
  playwrightPrevention: string;
  visionRejectRule: string;
}

/**
 * Persistent Mistake Memory Ledger ("Zero-Hallucination Regression Guard").
 * Every real-world visual/interaction mistake reported during QA is permanently recorded here
 * so both Playwright deterministic guards AND Vision AI prompts explicitly enforce against repeating it.
 */
export const KNOWN_MISTAKES_LEDGER: KnownMistakeEntry[] = [
  {
    id: "ERR-001",
    stepPatterns: ["el1-canvas", "*"],
    title: "Interior Arrow Covering Content / Logo",
    symptom: "In 4.3 Visual Canvas, the red pointer arrow was placed INSIDE the red highlight box on top of the client's site logo.",
    rootCause: "Fallback arrow placement used (left + 16, top + 16) inside the target rect when right/bottom viewport margins were narrow.",
    playwrightPrevention: "Enforce exterior-only arrow placement on all annotators; for large regions like Visual Canvas, inset top/left margins so the arrow sits strictly outside the red box border.",
    visionRejectRule: "FAIL (ok: false) if the red pointer arrow sits INSIDE the red highlight box or covers a website logo/text instead of pointing at the box from OUTSIDE.",
  },
  {
    id: "ERR-002",
    stepPatterns: ["el1-", "el10-", "el2-", "el3-", "el4-", "el5-", "el6-", "el11-"],
    title: "Unclosed Elementor Atomic Elements Card & Bottom Snackbar",
    symptom: "In 5.1 Search Box, 4.3, and 11.2, the ~410px 'Atomic Elements [New] [X] / Activate now' card in #elementor-panel and the bottom 'You can enable the Atomic editor anytime from Editor Settings. X' toast remained visible.",
    rootCause: "Panel promo detector capped card height at 360px (missing the 410px Atomic card) and missed SVG-only close buttons and bottom snackbars.",
    playwrightPrevention: "Click the actual close 'X' button (up to 700px card height, matching SVG close icons and bottom snackbars) before every Elementor step.",
    visionRejectRule: "FAIL (ok: false) if an unclosed promotional card ('Atomic Elements', 'Activate now', 'Accessible structure matters / Install now') or bottom toast ('You can enable the Atomic editor anytime') is visible and cluttering the panel or canvas.",
  },
  {
    id: "ERR-003",
    stepPatterns: ["el3-edit-text", "el3-confirm-change"],
    title: "Indistinguishable / Duplicated Headline Edit ('TRUSTED TRUSTED...')",
    symptom: "In 8.2 Headline Text, Playwright typed 'TRUSTED TRUSTED PARTNER...' which looked almost identical to 8.1's original headline.",
    rootCause: "Fallback word-prefix substitution replaced only the first word and collided with the second word.",
    playwrightPrevention: "Always type an unmistakably distinct replacement phrase ('DEMO HEADLINE' or 'Demo Headline' matching original case) so 8.1 vs 8.2 is obvious at a glance, then revert 100% back to the original headline after 8.3.",
    visionRejectRule: "FAIL (ok: false) for 8.2/8.3 if the headline contains stuttered duplicate words like 'TRUSTED TRUSTED' or did not visibly change to the demo headline.",
  },
  {
    id: "ERR-004",
    stepPatterns: ["el4-select-image"],
    title: "Inner Section Photo Mislabeled as 9.1 Hero Image",
    symptom: "In 9.1 Hero Image, Playwright scrolled down to the 'ABOUT US' section, selected a secondary staff photo, and called it 'Hero Image'.",
    rootCause: "el4 searched the entire page for .elementor-widget-image before checking whether the top Hero section used a Section/Container Background Image.",
    playwrightPrevention: "Check the Hero Zone (docTop < 650px) first: use a Hero Image Widget only if it sits inside the Hero Zone; otherwise select the Hero Section/Container Background Image (Style -> Background -> Choose Image) and sync 9.1 copy.",
    visionRejectRule: "FAIL (ok: false) if step 9.1 says 'Hero Image' while the highlighted image is clearly in a lower inner section (such as 'ABOUT US', 'OUR TEAM', 'PRODUCTS', or footer) instead of the top hero banner.",
  },
  {
    id: "ERR-005",
    stepPatterns: ["el4-open-library", "el4-pick-image"],
    title: "Blank Loading WordPress Media Library Modal",
    symptom: "In 9.2 Open the Media Library, the screenshot showed an empty white modal with a grey loading spinner dot before thumbnails loaded.",
    rootCause: "5-second attachment count loop exited before admin-ajax query-attachments finished and before <img> naturalWidth decoded.",
    playwrightPrevention: "Wait up to 25s until .media-modal .spinner.is-active is hidden AND visible .attachment img elements have complete && naturalWidth > 10 (re-triggering Media Library tab once if AJAX stalls).",
    visionRejectRule: "FAIL (ok: false) if the Insert Media / Media Library modal shows a blank white grid or loading spinner with zero visible image thumbnails.",
  },
  {
    id: "ERR-006",
    stepPatterns: ["el6-add-container"],
    title: "11.1 Add Container Missing Box & Sticky Header Conflict",
    symptom: "11.1 failed with zero boxes when a sticky header covered the top section '+' handle and the bottom '#elementor-add-new-section' drifted on scroll.",
    rootCause: "annotateEl6Step called el6VisibleBox without scroll:true after layout shift, and static copy said 'at the top of the canvas' which caused Vision SoM to reject the bottom '+' button.",
    playwrightPrevention: "Disable smooth-scroll globally, center '#elementor-add-new-section .elementor-add-section-button' when top handle is occluded, and dynamically sync 11.1 instruction to match whichever '+' button is boxed.",
    visionRejectRule: "FAIL (ok: false) if 11.1 highlights nothing or highlights the top-left panel Add Element button instead of the canvas section/container '+' button.",
  },
  {
    id: "ERR-007",
    stepPatterns: ["el6-open-widget-area", "el6-"],
    title: "Mid-Smooth-Scroll Shifted Box & Sibling-Crossing Arrow on 11.2",
    symptom: "In 11.2 Widget Area, the red box sat ~25px down-left off the pink '+' circle (over blank space) and the arrow crossed over the folder & AI icons.",
    rootCause: "scrollIntoView triggered CSS scroll-behavior:smooth inside the preview iframe while getBoundingClientRect() ran 0ms later mid-scroll; right-side arrow placement crossed sibling circle buttons.",
    playwrightPrevention: "Inject 'scroll-behavior: auto !important' into main + iframe documents, settle 2 animation frames before measuring rects, and choose top/left arrow placement when sibling icons sit immediately to the right.",
    visionRejectRule: "FAIL (ok: false) if the red box is shifted off-center onto blank space below/beside the pink '+' circle button, or if the arrow shaft crosses directly over adjacent toolbar icons.",
  },
  {
    id: "ERR-008",
    stepPatterns: ["el6-pick-flexbox", "el6-pick-structure", "el6-open-widget-picker"],
    title: "Blind Coordinate Click Missing '+' and Cascading 11.3–11.5 Failures",
    symptom: "11.3, 11.4, and 11.5 all went missing because clicking stale (x,y) coordinates in 11.3 missed the '+' button and never opened Flexbox/Structure.",
    rootCause: "el6ClickAt(page, box) used raw mouse coordinates instead of clicking the live DOM element and verifying the post-click state appeared.",
    playwrightPrevention: "Click live DOM elements directly (locator/evaluate click), verify post-click target state (Flexbox/Grid -> Structure presets -> .elementor-first-add), and invoke AI Teacher recovery if state did not open.",
    visionRejectRule: "FAIL (ok: false) if 11.3 does not show Flexbox/Grid options, 11.4 does not show 'Select your structure' preset tiles, or 11.5 does not show an empty container '+' button.",
  },
  {
    id: "ERR-009",
    stepPatterns: ["el5-edit-button-text", "el5-set-button-url"],
    title: "Button Text/Link Boxing the Elementor AI Sparkle Icon Instead of Input Field",
    symptom: "On 10.2 (Button Text), the red box framed the tiny purple Elementor AI sparkle icon button beside 'Text' instead of the actual text input box.",
    rootCause: "mainDocBox queried 'input, textarea, button' and matched .e-ai-button inside .elementor-control-text before the <input>.",
    playwrightPrevention: "Query strictly text/URL inputs (input/textarea/contenteditable) with width >= 50px and exclude <button>, .e-ai-button, and dynamic-tag icons.",
    visionRejectRule: "FAIL (ok: false) if the red highlight box frames a tiny AI sparkle icon (e-ai-button) or label text instead of the actual editable Text/Link input field.",
  },
  {
    id: "ERR-010",
    stepPatterns: ["el3-select-heading", "el3-edit-text", "el3-confirm-change"],
    title: "Chapter 8.2 Rewriting a Bottom CTA Section Instead of the Top Hero Headline",
    symptom: "8.1 highlighted the hero headline at the top of the page, but 8.2 scrolled to the bottom of the page and typed 'Demo Headline' into a different footer CTA banner.",
    rootCause: "pickHeroHeading allowed a bottom-of-page <h1> to outscore an above-the-fold hero <h2>/Atomic Heading, so 8.1 fell back to Vision SoM (top) while 8.2 re-ran pickHeroHeading (bottom).",
    playwrightPrevention: "Reset iframe scroll to y=0, strictly prioritize headings inside the top hero fold (docTop <= 950px), and lock [data-el3hero='1'] across 8.1 -> 8.2 -> 8.3.",
    visionRejectRule: "FAIL (ok: false) if 8.1 or 8.2 highlights a heading in a bottom CTA banner/footer instead of the primary top hero section.",
  },
  {
    id: "ERR-011",
    stepPatterns: ["el6-add-container", "el6-remove-section"],
    title: "Nested Container Hover Drift Leaving Red Box on Blank Canvas Space",
    symptom: "On 11.1 (Add Container), the red highlight box sat on blank gray canvas space below while the visible pink [+ | ::: | ×] bar was higher up at the top of the Hero section.",
    rootCause: "el6RevealAddHandle matched a nested child container (.e-con) whose hover handle disappeared when Elementor's hover shifted to the outer parent section before the screenshot.",
    playwrightPrevention: "Target only top-level containers (.e-con.e-parent, :not(.e-con-child), .elementor-top-section) and pin the matched section's .elementor-element-overlay visible with CSS (#el6-pin-add-overlay / #el6-pin-rm-overlay) until restore.",
    visionRejectRule: "FAIL (ok: false) if the red box on 11.1 or 11.7 sits on blank canvas space or text instead of directly framing the visible pink '+' (Add Container) or '×' (Delete) icon.",
  },
  {
    id: "ERR-012",
    stepPatterns: ["el5-select-button", "el5-edit-button-text", "el5-set-button-url"],
    title: "Elementor Discovery Opening Inner Page (About Us) Instead of Homepage with CTA Buttons",
    symptom: "Chapter 10 (10.1–10.3) missed all CTA buttons on tmsplus.six.my because the scanner opened 'About Us' (post=165, zero buttons) instead of the Homepage (post=133, 4 CTA buttons).",
    rootCause: "REST probe fetched only per_page=10 (missing older Front Page), home probe navigated to /wp-admin instead of public siteBaseUrl, and restUrl overrode homeUrl.",
    playwrightPrevention: "Discover Elementor URL using public homepage admin bar (#wp-admin-bar-elementor_edit) -> Pages '— Front Page' badge -> REST per_page=50 homepage match BEFORE any inner-page fallback.",
    visionRejectRule: "FAIL (ok: false) if 10.1 fails to highlight a visible CTA button on the page canvas.",
  },
  {
    id: "ERR-013",
    stepPatterns: ["el7-verify-copy"],
    title: "Chapter 12.3 Section Copy Zero Boxes on Tall Sections After Missed Duplicate Click",
    symptom: "12.3 (Duplicated Section / el7-verify-copy) failed with zero highlight boxes on ficusv3.six.my after 12.1 and 12.2 passed.",
    rootCause: "el7ClickDuplicate relied only on raw mouse coordinates with a 3s twin wait, and annotateEl7Step's fallback loop rejected any section taller than window.innerHeight (r.y < 0 || r.y + r.height > window.innerHeight).",
    playwrightPrevention: "Click .elementor-context-menu-list__item-duplicate via real DOM .click() first (with mouse fallback if menu stays open), wait up to 6s for twinId, and accept partially visible / tall sections (>=120px visible vertical overlap) in annotateEl7Step fallback before clamping to viewport.",
    visionRejectRule: "FAIL (ok: false) if 12.3 fails to highlight a visible duplicated section on the canvas.",
  },
  {
    id: "ERR-014",
    stepPatterns: ["*"],
    title: "dismissBlockingModals Hiding Elementor V2 Top Bar (#elementor-editor-wrapper-v2) and Opening E-Menu",
    symptom: "Starting at 5.1, the Elementor Top Bar vanished completely, the dark E-menu (Site Settings / Theme Builder / Exit to WordPress) stayed open over the left panel, and every Top Bar chapter (6.1–6.4 Navigator, 7.1 Devices, 13.1–13.3 Publish/Save) failed with zero boxes.",
    rootCause: "dismissBlockingModals scanned every <div> for 'what's new' / 'elementor ai' without excluding ancestors of <header> (#elementor-editor-wrapper-v2), so it clicked the top-left E-menu button and set display:none !important on the entire Top Bar wrapper.",
    playwrightPrevention: "Explicitly exclude #elementor-editor-wrapper-v2, .elementor-app-bar, and any element containing <header>, #elementor-editor-wrapper-v2, or Top Bar buttons (Structure / Add Element / Save Options) in dismissBlockingModals, and only click explicit close/dismiss buttons.",
    visionRejectRule: "FAIL (ok: false) if the Elementor Top Bar is missing or the dark E-menu dropdown (Site Settings / Theme Builder / Exit to WordPress) covers the left Widget Panel on 5.1–5.2.",
  },
  {
    id: "ERR-015",
    stepPatterns: ["*"],
    title: "Vision AI Overriding Valid Playwright Boxes & Rewriting Locked Step Instructions",
    symptom: "On 11.2, 11.5, 12.1, and 13.2, Playwright drew the exact right box, but fallback Vision QA failed the step over a reappearing bottom snackbar, triggered Set-of-Mark takeover onto wrong controls (e.g. Widgets tab, spinning Publish button), and rewrote the step instruction.",
    rootCause: "run-scan.ts ran Vision QA on every valid Playwright box, let verdict.ok===false throw away valid DOM boxes, allowed SoM to overwrite planStep.instruction, and lacked persistent CSS suppression for MUI snackbars and Publish spinner waits.",
    playwrightPrevention: "Deterministic-First pipeline: never run Vision AI override when Playwright passes the 0ms geometry gate, call Vision AI Set-of-Mark ONLY on true errors (0 boxes after deterministic retry), NEVER overwrite locked instructions with AI output, inject persistent CSS (#guidebook-hide-promos) for snackbars, and wait for Elementor's Publish spinner to clear before 13.1/13.2.",
    visionRejectRule: "AI fallback must only return a box targetId when Playwright fails — never rewrite instructions or override valid deterministic boxes.",
  },
  {
    id: "ERR-016",
    stepPatterns: ["el3-edit-text", "blog-featured-image"],
    title: "8.2 Missing H3 Animated Headline & 15.6 Showing Missing/Categories When Featured Image Absent",
    symptom: "On ficusv3.six.my, 8.2 typed 'Demo Headline' into the hero H3 Animated Headline but boxed a different H2 card below; 15.6 first boxed Categories, then showed an empty '15.6 Featured Image' heading with a 'Screenshot missing' warning after being marked notApplicable.",
    rootCause: "annotateEl3Step queried only h1, h2, .elementor-heading-title (omitting h3 / .elementor-headline) after React re-render dropped [data-el3hero='1']; section-4-blog.ts fell back to an unfiltered panel toggle; and claimGuideSteps strips notApplicable steps without screenshotUrl so renderBlogSection received step=undefined.",
    playwrightPrevention: "In 8.2 (edit-text), locate the heading containing the typed demo text first across h1, h2, h3, .elementor-heading-title, .elementor-headline, [data-e-type*='heading']; in 15.6, match only genuine Featured Image controls, emit __SKIP_NO_FEATURED_IMAGE__ (notApplicable) when absent, and in renderBlogSection omit the step whenever step?.notApplicable OR ((!step || !step.screenshotUrl) && hasOtherEditorShots) so Scheduling renumbers cleanly to 15.6.",
    visionRejectRule: "FAIL (ok: false) if 8.2 boxes a heading other than the one showing Demo Headline, or if 15.6 boxes Categories instead of Set featured image.",
  },
  {
    id: "ERR-017",
    stepPatterns: ["blog-featured-image", "blog-scheduling", "blog-excerpt"],
    title: "dismissBlockingModals Hiding Gutenberg Post Summary Sidebar via Generic div Scan",
    symptom: "On mmssg.multicoasia.com (and ficusv3.six.my Featured Image), Gutenberg's top Post Summary panel disappeared (hiding Set featured image, Publish: Immediately, and Add an excerpt), leaving only Yoast SEO, Categories, and Tags in the sidebar.",
    rootCause: "Elementor injects a 'Generate with Elementor AI' button (.e-featured-image-ai) inside Gutenberg's .editor-post-summary; dismissBlockingModals scanned every generic <div> for 'elementor ai' and set display:none !important on the entire Gutenberg summary block.",
    playwrightPrevention: "Remove generic 'div' from dismissBlockingModals snackCands (match only real dialogs/snackbars/alerts/fixed overlays) and explicitly exclude .editor-sidebar, .interface-interface-skeleton__sidebar, .interface-complementary-area, .editor-post-summary, and #wpbody-content.",
    visionRejectRule: "FAIL (ok: false) if Gutenberg's Post Summary controls (Set featured image / Publish: Immediately / Add an excerpt) are missing from the Post sidebar.",
  },
  {
    id: "ERR-018",
    stepPatterns: ["el6-add-container"],
    title: "11.1 Boxing Teal Theme Builder 'Header' Badge Covering Hero's Pink '+' Handle",
    symptom: "On mmssg.multicoasia.com, 11.1 (Add Container) drew its red box on top of the teal '✏ Header' Theme Builder badge at the top of the Hero instead of a clean visible pink [+ | ::: | ×] handle bar.",
    rootCause: "el6RevealAddHandle accepted the Hero section's '+' handle at y=0 even though it was buried underneath Elementor's transparent Theme Builder Header overlay (.elementor-document-handle).",
    playwrightPrevention: "Hit-test every candidate '+' handle in el6RevealAddHandle (reject r.top < 28, any overlap with .elementor-document-handle, or elementFromPoint hitting header/.elementor-document-handle), and scroll down through top-level page sections (y=240px) until an unobstructed pink [+ | ::: | ×] bar is visible.",
    visionRejectRule: "FAIL (ok: false) if 11.1 highlights the teal 'Header' Theme Builder badge instead of the pink '+' Add Container handle.",
  },
  {
    id: "ERR-019",
    stepPatterns: ["*"],
    title: "Site Kit / WordPress Guided Onboarding Tour Popover ('STEP 1 OF 3' / 'Skip tour') Covering Admin Screenshots",
    symptom: "On priscelaannco.com Figure 2.1 (Dashboard Left Navigation Sidebar), a floating onboarding popover ('STEP 1 OF 3 — Welcome, Ann! ... [Skip tour] [Next]') stayed open over the WordPress Dashboard in the captured screenshot.",
    rootCause: "dismissBlockingModals matched only exact single-word 'skip', 'got it', or 'dismiss' button labels (missing 'Skip tour' / 'End tour' / 'Maybe later') and did not suppress Site Kit, React Joyride, Shepherd, Intro.js, or WP Pointer tour tooltip containers.",
    playwrightPrevention: "In dismissBlockingModals (lib/sections/editor-recovery.ts), suppress .googlesitekit-tour-tooltip, .react-joyride__tooltip, .shepherd-element, .introjs-tooltip, and .wp-pointer via CSS, click 'Skip tour' / 'Skip this tour' / 'End tour' / 'Exit tour' / 'Maybe later' buttons on floating popovers, and hide their ancestor fixed/absolute popover container immediately so read-only AJAX blocks cannot leave the tour visible.",
    visionRejectRule: "FAIL (ok: false) if a floating WordPress/plugin guided tour or welcome popover (e.g. 'STEP 1 OF 3', 'Welcome, ...', 'Skip tour', Site Kit / Joyride / Shepherd tooltip) covers any part of the admin dashboard or editor screenshot.",
  },
  {
    id: "ERR-020",
    stepPatterns: ["el4-select-image", "el4-open-library", "el4-pick-image"],
    title: "9.1 Selecting Faint/Buried Hero Watermark Leaving Left Panel on Widgets Grid & Cascading 9.2/9.3 Media Library Timeout",
    symptom: "On priscelaannco.com, 9.1 (Select Hero Image) boxed a faint 'AP' watermark behind the hero headline while the left Elementor panel stayed on the Elements/Widgets grid instead of Edit Image, causing 9.2 (Open Media Library) and 9.3 (Pick Replacement) to time out after 25s.",
    rootCause: "section-3-elementor-4.ts ranked image widgets purely by area without filtering low-opacity/pointer-events:none or elementFromPoint-obscured images, and relied solely on canvas mouse clicks that got intercepted by overlapping hero text containers.",
    playwrightPrevention: "Deprioritize faint (opacity < 0.45), pointer-events:none, or elementFromPoint-obscured image widgets in favor of unobstructed photos; if a canvas click fails to open Edit Image in the left panel, programmatically select the widget via Elementor's $e.run('document/elements/select', { container }) or open the Structure/Navigator tree and click the Image item before closing Structure.",
    visionRejectRule: "FAIL (ok: false) if 9.1 (Select the Hero Image) leaves the left Elementor panel on the generic Elements/Widgets grid instead of Edit Image or Edit Container/Section Style.",
  },
  {
    id: "ERR-021",
    stepPatterns: ["el4-select-image", "el4-open-library", "el4-pick-image", "el5-select-button", "el5-edit-button-text", "el5-set-button-url"],
    title: "Blindly Annotating Greyed-Out / Unclickable Sections Instead of Moving to Another Clickable Section",
    symptom: "On priscelaannco.com, 6.1 (Select CTA Button) drew a red box over a dimmed/greyed-out unclickable button while the left panel stayed on Elements, causing 6.2 (Button Text) and 6.3 (Button Link) to fail with 'did not expose its Content control'; and 5.3 (pick-image) ran canvas click logic before checking whether the Media Library modal was already open.",
    rootCause: "section-3-elementor-5.ts and section-3-elementor-4.ts picked only a single highest-scoring candidate without checking ancestor .elementor-hidden-desktop / opacity < 0.45 / pointer-events:none / nested non-editable templates, never moved on to the next candidate in another section when the click left the panel on Elements, and annotated the unselected target anyway.",
    playwrightPrevention: "Filter out candidates with desktop-hidden (.elementor-hidden-desktop), dimmed (opacity < 0.45), pointer-events:none, or non-editable nested template ancestors; iterate ranked candidates across sections until one opens its editable panel controls (Text/URL for el5, Choose Image for el4); refuse to annotate if no candidate is verified selectable; and in el4 5.3 skip canvas clicks when .media-modal is already open.",
    visionRejectRule: "FAIL (ok: false) if 5.1/6.1 highlights a greyed-out/hidden-on-desktop/unclickable section or leaves the left Elementor panel on the generic Elements/Widgets grid instead of Edit Image or Edit Button.",
  },
  {
    id: "ERR-022",
    stepPatterns: ["blog-post-settings", "blog-categories", "blog-tags", "blog-featured-image", "blog-scheduling", "blog-excerpt"],
    title: "Onboarding Tour Blocking Add Post Click & WP 7.0 DataForm Featured Image / Date / Excerpt Sidebar Rows Missed",
    symptom: "On priscelaannco.com (WordPress 7.0), 8.3 (Post Settings) failed when the tour blocked Add Post, and even inside the Post editor Featured Image, Scheduling (Date -> Immediately), and Post Excerpt (Excerpt -> (no excerpt)) returned zero boxes.",
    rootCause: "section-4-blog.ts ran ensureBlogDraft before dismissBlockingModals with no post-new.php fallback; and WordPress 7.0 DataForm Post Summary renders Set featured image, Excerpt/(no excerpt), and Date/Immediately as DataForm div/span blocks without legacy .editor-post-featured-image or .editor-post-panel__row classes.",
    playwrightPrevention: "In ensureBlogDraft, call dismissBlockingModals before clicking a.page-title-action and fall back directly to page.goto('post-new.php') if still on edit.php; enforce blogMeasure's 6-ancestor opacity>=0.05 visibility gate so hover-only opacity:0 DataForm buttons are skipped in favor of visible 'Set featured image', 'Immediately'/'Date' control, and '(no excerpt)'/'Excerpt' controls.",
    visionRejectRule: "FAIL (ok: false) if Categories/Tags screenshots show the edit.php Posts list instead of the Post editor, or if Scheduling/Excerpt fails to box the Date/Immediately or Excerpt control.",
  },
  {
    id: "ERR-023",
    stepPatterns: ["media-edit-image"],
    title: "Media Library Edit Image Failing When Top-Left Tile Blocked by Popover or First Asset Lacks Edit Image",
    symptom: "On priscelaannco.com, 16.7 / 9.7 (Media — Edit Image / media-edit-image) failed with zero boxes when opening Attachment Details.",
    rootCause: "openFirstImageDetails in section-5-media.ts clicked the first grid tile without calling dismissBlockingModals first and never tried subsequent raster image tiles when the first asset did not expose button.edit-attachment.",
    playwrightPrevention: "Call dismissBlockingModals before clicking grid tiles in openFirstImageDetails, rank jpg/png/gif/webp tiles ahead of SVG/non-image icons, and iterate through up to 6 tiles (closing modals without button.edit-attachment) until Edit Image is visible.",
    visionRejectRule: "FAIL (ok: false) if Media Edit Image highlights anything other than the visible Edit Image button inside Attachment Details.",
  },
];

export function getApplicableMistakes(planStep: PlanStep): KnownMistakeEntry[] {
  return KNOWN_MISTAKES_LEDGER.filter((entry) =>
    entry.stepPatterns.some(
      (pat) => pat === "*" || planStep.id === pat || planStep.id.startsWith(pat),
    ),
  );
}

export function buildVisionMistakeChecklistForStep(planStep: PlanStep): string {
  const rules = getApplicableMistakes(planStep);
  if (rules.length === 0) return "";
  return (
    "MANDATORY ZERO-HALLUCINATION REGRESSION CHECKLIST (FROM PAST QA MISTAKES — NEVER REPEAT):\n" +
    rules.map((r) => `- [${r.id}] ${r.visionRejectRule}`).join("\n")
  );
}
