import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";
import { dismissBlockingModals } from "./editor-recovery";

/**
 * Section 4 Blog — posts, categories, tags, featured image, scheduling,
 * excerpt (section-4-blog.ts).
 *
 * All figures are pre-click: the red box lands on the control the reader
 * should press next. We never publish, save, type, or change a post. The
 * editor figures use one temporary empty auto-draft so the natural panels
 * (Categories, Tags, Publish: Immediately, Add an excerpt…) are visible
 * without touching live content. WordPress cleans auto-drafts on its own;
 * the draft is never shown in All Posts and is never published.
 *
 * gx field check 2026-10-18 (WordPress 7.1.3, Gutenberg, Astra):
 * - All Posts button is "Add Post" (not "Add New Post").
 * - Settings is the exact aria-label "Settings" (Astra also has an
 *   "Astra Settings" button; never click that by prefix).
 * - Categories and Tags are collapsed panel headers in the Post sidebar.
 * - Featured image is a full-width "Set featured image" button.
 * - A draft's scheduling control is the "Immediately" button in the
 *   Publish row; it opens the date picker.
 * - Excerpt is the "Add an excerpt…" dropdown row, not a panel.
 * - The admin account menu and the post Author row must be masked.
 */

export const BLOG_SECTION_TITLE = "15. Blog Posts";

const BLOG_STEPS = [
  "all-posts",
  "add-post",
  "post-settings",
  "categories",
  "tags",
  "featured-image",
  "scheduling",
  "excerpt",
] as const;

type BlogStepKey = (typeof BLOG_STEPS)[number];

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

export function isBlogStep(step: PlanStep): boolean {
  if (step.id.startsWith("blog-")) return true;
  if (/elementor|wp-login|visit site|view site|edit\.php\?post_type|upload\.php|nav-menus|users\.php|options-|plugins\.php|themes\.php/i.test(identityHaystack(step))) {
    return false;
  }
  return /blog posts|categories and tags|featured image|schedule a post|post excerpt/i.test(`${step.title} ${step.sectionTitle}`);
}

function blogStep(
  id: BlogStepKey,
  stepNumber: number,
  title: string,
  instruction: string,
  urlPath: string,
  highlightSelectors: string[],
  labels: string[],
  calloutNote: string,
): PlanStep {
  return {
    id: `blog-${id}`,
    stepNumber,
    sectionTitle: BLOG_SECTION_TITLE,
    title,
    instruction,
    urlPath,
    action: "click",
    highlightSelectors,
    labels,
    figureCaption: `Figure ${stepNumber} — ${title}`,
    calloutNote,
    preferPlanHighlights: true,
    prepareBeforeAnalysis: id !== "all-posts" && id !== "add-post",
  };
}

export const buildBlogSteps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps: PlanStep[] = [
    blogStep(
      "all-posts",
      i++,
      "All Posts",
      "In the left admin menu, click All Posts [All Posts] to see every article. Posts are dated articles; use Pages for permanent content.",
      "edit.php",
      ["#menu-posts .wp-submenu a[href='edit.php']"],
      ["All Posts"],
      "Posts are for news and updates; Pages are for permanent content.",
    ),
    blogStep(
      "add-post",
      i++,
      "Add Post",
      "On the All Posts screen, click Add Post [Add Post] to start a new article. The editor opens a draft; nothing is public until you publish.",
      "edit.php",
      ["a.page-title-action"],
      ["Add Post"],
      "Add Post creates a draft first; publish only after the article is ready.",
    ),
    blogStep(
      "post-settings",
      i++,
      "Post Settings",
      "Click the Settings icon [Post Settings] at the top right to open the Post sidebar. If the sidebar is already open, skip this step.",
      "edit.php",
      ['button[aria-label="Settings"]'],
      ["Post Settings"],
      "The Post sidebar holds Categories, Tags, Featured image, scheduling, and the excerpt.",
    ),
    blogStep(
      "categories",
      i++,
      "Categories",
      "Open Categories [Categories] in the Post settings sidebar and tick every category that fits the article.",
      "edit.php",
      ["button.components-panel__body-toggle"],
      ["Categories"],
      "Every post should have at least one category so readers can find related articles.",
    ),
    blogStep(
      "tags",
      i++,
      "Tags",
      "Open Tags [Tags] below Categories and add a few specific keywords. Press Enter after each tag; tags are optional.",
      "edit.php",
      ["button.components-panel__body-toggle"],
      ["Tags"],
      "Use a few specific tags; avoid repeating the category name.",
    ),
    blogStep(
      "featured-image",
      i++,
      "Featured Image",
      "Click Set featured image [Featured Image] to choose the image that represents the post in listings and social previews.",
      "edit.php",
      ["button.editor-post-featured-image__toggle"],
      ["Featured Image"],
      "Use a clear landscape image; the theme may crop it in post lists.",
    ),
    blogStep(
      "scheduling",
      i++,
      "Scheduling",
      "Under Publish, click Immediately [Scheduling] to choose a future date and time. The post is not public until the scheduled time.",
      "edit.php",
      ["button.editor-post-schedule__dialog-toggle"],
      ["Scheduling"],
      "Scheduling publishes automatically at the chosen time; you can switch back to Immediately before publishing.",
    ),
    blogStep(
      "excerpt",
      i++,
      "Post Excerpt",
      "Click Add an excerpt [Post Excerpt] and write one or two sentences that summarize the article. Some themes show it in listings and search results.",
      "edit.php",
      [".editor-post-excerpt__dropdown button"],
      ["Post Excerpt"],
      "A good excerpt helps readers decide whether to open the article.",
    ),
  ];
  return { steps, nextIndex: i };
};

const draftByPage = new WeakMap<Page, number>();
const blogDialogPages = new WeakSet<Page>();

/**
 * The block editor asks beforeunload when a clean-looking auto-draft is
 * left. Playwright dismisses unhandled dialogs by default, which cancels
 * the navigation and would strand the next step on the editor. Accept only
 * beforeunload; leave every other dialog at the default dismiss behavior.
 */
function ensureBlogDialogHandler(page: Page): void {
  if (blogDialogPages.has(page)) return;
  blogDialogPages.add(page);
  page.on("dialog", async (dialog) => {
    if (dialog.type() === "beforeunload") {
      await dialog.accept().catch(() => undefined);
    } else {
      await dialog.dismiss().catch(() => undefined);
    }
  });
}

/**
 * Hide editor chrome that is unrelated to the blog lesson: the Astra
 * upgrade row, its empty row container, the LiteSpeed side meta box, and
 * the Elementor AI link under Featured image. This is visual cleanup only;
 * it changes no post data.
 */
async function cleanBlogEditorChrome(page: Page): Promise<void> {
  await page.evaluate(() => {
    const ad = document.querySelector(".ast-pro-upgrade-cta-wrapper") as HTMLElement | null;
    if (ad) {
      ad.style.display = "none";
      const row = ad.closest(".components-panel__row") as HTMLElement | null;
      if (row) row.style.display = "none";
    }
    const ai = document.querySelector(".e-featured-image-ai") as HTMLElement | null;
    if (ai) ai.style.display = "none";
    const metaAreas = document.querySelectorAll(".edit-post-meta-boxes-area, .interface-interface-skeleton__footer");
    for (let i = 0; i < metaAreas.length; i++) (metaAreas[i] as HTMLElement).style.display = "none";
  }).catch(() => undefined);
  await page.waitForTimeout(300);
}

async function ensureAdminMenuUnfolded(page: Page): Promise<void> {
  const folded = await page.evaluate(() => document.body.classList.contains("folded")).catch(() => false);
  if (!folded) return;
  const collapse = page.locator("#collapse-menu").first();
  if (await collapse.isVisible().catch(() => false)) {
    await collapse.click({ timeout: 4000 }).catch(() => undefined);
    await page.waitForTimeout(400);
  }
}

async function scrollPanelIntoView(page: Page, name: string): Promise<void> {
  await page.evaluate((panelName: string) => {
    const buttons = document.querySelectorAll("button.components-panel__body-toggle");
    for (let i = 0; i < buttons.length; i++) {
      const el = buttons[i] as HTMLElement;
      const text = (el.innerText || "").replace(/\s+/g, " ").trim();
      if (text.toLowerCase() !== panelName.toLowerCase()) continue;
      el.scrollIntoView({ block: "center", inline: "nearest" });
      return;
    }
  }, name).catch(() => undefined);
  await page.waitForTimeout(350);
}

function adminBase(page: Page): string {
  try {
    return `${new URL(page.url()).origin}/wp-admin/`;
  } catch {
    return "/wp-admin/";
  }
}

async function clearBlogTargets(page: Page): Promise<void> {
  await page.evaluate(() => {
    const stale = document.querySelectorAll("[data-blog-target]");
    for (let i = 0; i < stale.length; i++) stale[i].removeAttribute("data-blog-target");
  }).catch(() => undefined);
}

async function clearBlogAnnotations(page: Page): Promise<void> {
  await page.evaluate(() => {
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();
  }).catch(() => undefined);
}

async function parkBlogMouse(page: Page): Promise<void> {
  await page.mouse.move(720, 500).catch(() => undefined);
  await page.waitForTimeout(250);
}

async function blogWaitForEditor(page: Page): Promise<boolean> {
  await page.waitForFunction(() => {
    const w = window as any;
    if (!w || !w.wp || !w.wp.data || typeof w.wp.data.select !== "function") return false;
    const editor = w.wp.data.select("core/editor");
    if (!editor || typeof editor.getCurrentPostId !== "function") return false;
    return Number(editor.getCurrentPostId() || 0) > 0;
  }, { timeout: 30000 }).catch(() => undefined);
  await page.waitForSelector(".interface-interface-skeleton, .block-editor, .editor-sidebar", {
    state: "attached",
    timeout: 30000,
  }).catch(() => undefined);
  await page.waitForTimeout(900);
  return (await page.locator(".interface-interface-skeleton, .block-editor").count().catch(() => 0)) > 0;
}

async function blogWaitForList(page: Page): Promise<boolean> {
  await page.waitForSelector("a.page-title-action, #the-list, .wp-list-table", {
    state: "attached",
    timeout: 20000,
  }).catch(() => undefined);
  await page.waitForTimeout(500);
  return (await page.locator("a.page-title-action").count().catch(() => 0)) > 0;
}

/** Wait for a WordPress admin screen or the block editor to settle. */
export async function waitForBlogStable(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const bar = document.querySelector("#wpadminbar");
    const menu = document.querySelector("#adminmenu");
    if (!bar || !menu) return false;
    const editor = document.querySelector(".block-editor, .editor-sidebar, .interface-interface-skeleton");
    const list = document.querySelector("#the-list, a.page-title-action, #dashboard-widgets");
    return !!editor || !!list;
  }, { timeout: 25000 }).catch(() => undefined);
  await page.waitForTimeout(600);
}

async function blogCurrentPostId(page: Page): Promise<number> {
  return page.evaluate(() => {
    const w = window as any;
    if (!w || !w.wp || !w.wp.data || typeof w.wp.data.select !== "function") return 0;
    const editor = w.wp.data.select("core/editor");
    if (!editor || typeof editor.getCurrentPostId !== "function") return 0;
    const id = Number(editor.getCurrentPostId() || 0);
    return Number.isFinite(id) && id > 0 ? id : 0;
  }).catch(() => 0);
}

/**
 * Reuse one empty auto-draft across the editor figures. It is created by
 * clicking Add Post only after the pre-click Add Post figure is captured.
 * No content is typed or saved. If an auto-draft cannot be created, the
 * caller logs the failure and draws no box rather than faking evidence.
 */
async function ensureBlogDraft(page: Page): Promise<number | null> {
  const existing = draftByPage.get(page);
  if (existing) {
    const current = await blogCurrentPostId(page);
    if (current === existing && /\/wp-admin\/post\.php(?:[?#]|$)/.test(page.url())) return existing;
    const editUrl = new URL(`post.php?post=${existing}&action=edit`, adminBase(page)).toString();
    await page.goto(editUrl, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => undefined);
    await blogWaitForEditor(page);
    const id = await blogCurrentPostId(page);
    if (id === existing) return id;
    draftByPage.delete(page);
    process.stdout.write(`[section-4-blog] temporary draft ${existing} could not be reopened; creating another\n`);
  }

  const current = await blogCurrentPostId(page);
  if (current > 0) {
    draftByPage.set(page, current);
    return current;
  }

  const base = adminBase(page);
  if (!/\/wp-admin\/edit\.php(?:[?#]|$)/.test(page.url())) {
    await page.goto(new URL("edit.php", base).toString(), { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => undefined);
    await blogWaitForList(page);
  }

  // ERR-022: Dismiss onboarding tour popovers (e.g. Site Kit 'Welcome, ...') BEFORE clicking Add Post,
  // and if the click still fails to leave edit.php, navigate directly to post-new.php so 8.3-8.8 never stall on the list page.
  await dismissBlockingModals(page, "blog:ensure-draft");
  const add = page.locator("a.page-title-action").first();
  if (await add.isVisible().catch(() => false)) {
    await add.click({ timeout: 8000 }).catch(() => undefined);
    await page.waitForTimeout(800).catch(() => undefined);
  }
  if (/\/wp-admin\/edit\.php(?:[?#]|$)/.test(page.url())) {
    process.stdout.write(`[section-4-blog] Add Post click did not leave edit.php; navigating directly to post-new.php\n`);
    await page.goto(new URL("post-new.php", base).toString(), { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => undefined);
  }
  await blogWaitForEditor(page);
  const id = await blogCurrentPostId(page);
  if (!id) {
    process.stdout.write(`[section-4-blog] Add Post did not create a readable draft\n`);
    return null;
  }
  draftByPage.set(page, id);
  process.stdout.write(`[section-4-blog] using temporary empty auto-draft ${id}\n`);

  // Normalize post-new.php to the same post.php editor URL the later
  // figures use, so the top bar reads "Auto Draft" consistently.
  if (/\/post-new\.php(?:[?#]|$)/.test(page.url())) {
    const editUrl = new URL(`post.php?post=${id}&action=edit`, base).toString();
    await page.goto(editUrl, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => undefined);
    await blogWaitForEditor(page);
    const normalized = await blogCurrentPostId(page);
    if (normalized === id) process.stdout.write(`[section-4-blog] normalized draft ${id} to post.php\n`);
  }
  return id;
}

async function setPostSidebarOpen(page: Page, open: boolean): Promise<boolean> {
  const settings = page.locator('button[aria-label="Settings"]').first();
  if (!(await settings.count().catch(() => 0))) {
    process.stdout.write(`[section-4-blog] exact Settings button not found\n`);
    return false;
  }
  const pressed = await settings.getAttribute("aria-pressed").catch(() => null);
  const sidebarVisible = await page.locator(".editor-sidebar").isVisible().catch(() => false);
  const currentlyOpen = pressed === "true" || sidebarVisible;
  if (currentlyOpen !== open) {
    await settings.click({ timeout: 5000 }).catch(() => undefined);
    await page.waitForTimeout(700);
  }
  return true;
}

async function ensurePostTab(page: Page): Promise<boolean> {
  if (!(await setPostSidebarOpen(page, true))) return false;
  const sidebar = page.locator(".editor-sidebar").first();
  if (!(await sidebar.isVisible().catch(() => false))) {
    process.stdout.write(`[section-4-blog] Post settings sidebar is not visible\n`);
    return false;
  }
  const postTab = page.locator(".editor-sidebar__panel-tabs button").filter({ hasText: /^Post$/ }).first();
  if (await postTab.count()) {
    await postTab.click({ timeout: 4000 }).catch(() => undefined);
    await page.waitForTimeout(500);
  }
  return true;
}

async function scrollPostSidebar(page: Page, toBottom: boolean): Promise<void> {
  await page.evaluate((bottom: boolean) => {
    const sels = [
      '[id="edit-post:document"]',
      '.interface-interface-skeleton__sidebar',
      '.interface-complementary-area',
      '.editor-sidebar',
    ];
    for (let i = 0; i < sels.length; i++) {
      const el = document.querySelector(sels[i]) as HTMLElement | null;
      if (!el) continue;
      if (el.scrollHeight > el.clientHeight + 4) {
        el.scrollTop = bottom ? el.scrollHeight : 0;
      }
    }
  }, toBottom).catch(() => undefined);
  await page.waitForTimeout(350);
}

function panelToggle(page: Page, name: string): Locator {
  return page.locator("button.components-panel__body-toggle").filter({ hasText: new RegExp(`^${name}$`, "i") }).first();
}

async function setPanelOpen(page: Page, name: string, open: boolean): Promise<boolean> {
  const toggle = panelToggle(page, name);
  if (!(await toggle.count().catch(() => 0))) return false;
  const expanded = await toggle.getAttribute("aria-expanded").catch(() => null);
  if (expanded === "true" && !open) {
    await toggle.click({ timeout: 4000 }).catch(() => undefined);
    await page.waitForTimeout(350);
  } else if (expanded !== "true" && open) {
    await toggle.click({ timeout: 4000 }).catch(() => undefined);
    await page.waitForTimeout(350);
  }
  return true;
}

async function tagBlogTarget(page: Page, selector: string, key: string, exactText?: string): Promise<boolean> {
  return page.evaluate(({ sel, tag, exact }: { sel: string; tag: string; exact?: string }) => {
    const els = document.querySelectorAll(sel);
    for (let i = 0; i < els.length; i++) {
      const el = els[i] as HTMLElement;
      const text = (el.innerText || "").replace(/\s+/g, " ").trim();
      if (exact && text.toLowerCase() !== exact.toLowerCase()) continue;
      // Match blogMeasure's exact 6-ancestor visibility gate so we never stamp an opacity:0/hidden-ancestor node
      let hidden = false;
      let cur: HTMLElement | null = el;
      for (let k = 0; k < 6 && cur; k++) {
        const cs = window.getComputedStyle(cur);
        if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) {
          hidden = true;
          break;
        }
        cur = cur.parentElement;
      }
      if (hidden) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      el.setAttribute("data-blog-target", tag);
      return true;
    }
    return false;
  }, { sel: selector, tag: key, exact: exactText }).catch(() => false);
}

export async function prepareBlogStep(page: Page, stepKey: string): Promise<void> {
  ensureBlogDialogHandler(page);
  await waitForBlogStable(page);
  await parkBlogMouse(page);
  await clearBlogTargets(page);

  if (stepKey === "all-posts") {
    if (!(await blogWaitForList(page))) {
      process.stdout.write(`[section-4-blog:prepare:${stepKey}] All Posts screen did not settle\n`);
      return;
    }
    await dismissBlockingModals(page, `blog:${stepKey}`);
    await ensureAdminMenuUnfolded(page);
    let tagged = await tagBlogTarget(page, "#menu-posts .wp-submenu a[href='edit.php']", stepKey, "All Posts");
    if (!tagged) tagged = await tagBlogTarget(page, "#menu-posts a.menu-top", stepKey);
    if (!tagged) process.stdout.write(`[section-4-blog:prepare:${stepKey}] All Posts menu item not found\n`);
    return;
  }

  if (stepKey === "add-post") {
    if (!(await blogWaitForList(page))) {
      process.stdout.write(`[section-4-blog:prepare:${stepKey}] All Posts screen did not settle\n`);
      return;
    }
    await dismissBlockingModals(page, `blog:${stepKey}`);
    const tagged = await tagBlogTarget(page, "a.page-title-action", stepKey);
    if (!tagged) process.stdout.write(`[section-4-blog:prepare:${stepKey}] Add Post button not found\n`);
    return;
  }

  if (!BLOG_STEPS.includes(stepKey as BlogStepKey)) {
    throw new Error(`section-4-blog: unknown step "${stepKey}"`);
  }

  const id = await ensureBlogDraft(page);
  if (!id) return;
  await blogWaitForEditor(page);
  // Dismiss Gutenberg "Welcome to the block editor" modal or admin pointers before interacting.
  await dismissBlockingModals(page, `blog:${stepKey}`);

  if (stepKey === "post-settings") {
    await setPostSidebarOpen(page, false);
    await cleanBlogEditorChrome(page);
    const settingsSelectors = [
      'button[aria-label="Settings"]',
      'button[aria-label*="Settings" i]',
      'button[aria-label*="Toggle settings" i]',
      '.interface-pinned-items button',
      'button.edit-post-header__settings',
      '.editor-header__settings button',
    ];
    let tagged = false;
    for (const sel of settingsSelectors) {
      tagged = await tagBlogTarget(page, sel, stepKey);
      if (tagged) break;
    }
    if (!tagged) process.stdout.write(`[section-4-blog:prepare:${stepKey}] exact Settings button not found\n`);
    return;
  }

  if (!(await ensurePostTab(page))) return;
  await cleanBlogEditorChrome(page);

  if (stepKey === "categories") {
    await setPanelOpen(page, "Categories", false);
    await scrollPanelIntoView(page, "Categories");
    const tagged = await tagBlogTarget(page, "button.components-panel__body-toggle", stepKey, "Categories");
    if (!tagged) process.stdout.write(`[section-4-blog:prepare:${stepKey}] Categories panel header not found\n`);
    return;
  }

  if (stepKey === "tags") {
    await setPanelOpen(page, "Categories", true);
    await setPanelOpen(page, "Tags", false);
    await scrollPanelIntoView(page, "Tags");
    const tagged = await tagBlogTarget(page, "button.components-panel__body-toggle", stepKey, "Tags");
    if (!tagged) process.stdout.write(`[section-4-blog:prepare:${stepKey}] Tags panel header not found\n`);
    return;
  }

  if (stepKey === "featured-image") {
    await scrollPostSidebar(page, false);
    let tagged = await tagBlogTarget(page, "button.editor-post-featured-image__toggle, .editor-post-featured-image button", stepKey);
    if (!tagged) {
      // ERR-022 / WP 7.0 DataForm: "Set featured image" may be a button, role=button, or dropzone container.
      tagged = await tagBlogTarget(page, ".editor-sidebar button, .editor-sidebar [role='button'], .interface-complementary-area button, .interface-complementary-area [role='button']", stepKey, "Set featured image");
    }
    if (!tagged) {
      tagged = await page
        .evaluate((tag: string) => {
          const sidebar = (document.querySelector(".editor-sidebar, .interface-complementary-area, .interface-interface-skeleton__sidebar") || document.body) as HTMLElement;
          const all = sidebar.querySelectorAll("button, [role='button'], a, div, span");
          for (let i = 0; i < all.length; i++) {
            const el = all[i] as HTMLElement;
            const txt = (el.innerText || "").replace(/\s+/g, " ").trim().toLowerCase();
            if (txt !== "set featured image") continue;
            const r = el.getBoundingClientRect();
            if (r.width < 60 || r.height < 16 || r.height > 90) continue;
            let hidden = false;
            let cur: HTMLElement | null = el;
            for (let k = 0; k < 6 && cur; k++) {
              const cs = window.getComputedStyle(cur);
              if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) { hidden = true; break; }
              cur = cur.parentElement;
            }
            if (hidden) continue;
            el.setAttribute("data-blog-target", tag);
            return true;
          }
          return false;
        }, stepKey)
        .catch(() => false);
    }
    if (!tagged) {
      await setPanelOpen(page, "Featured image", true);
      await scrollPanelIntoView(page, "Featured image");
      tagged = await tagBlogTarget(page, "button.editor-post-featured-image__toggle, .editor-post-featured-image button", stepKey);
    }
    if (!tagged) {
      // Only match an exact "Featured image" panel toggle — NEVER fall back to Categories or other panels (ERR-016).
      tagged = await tagBlogTarget(page, "button.components-panel__body-toggle", stepKey, "Featured image");
    }
    if (!tagged) process.stdout.write(`[section-4-blog:prepare:${stepKey}] No Featured image control on this site; will skip 15.6 cleanly\n`);
    return;
  }

  if (stepKey === "scheduling") {
    await scrollPostSidebar(page, false);
    let tagged = await tagBlogTarget(
      page,
      "button.editor-post-schedule__dialog-toggle, button.edit-post-post-schedule__toggle, .editor-post-schedule__panel-dropdown button",
      stepKey,
    );
    if (!tagged) {
      // ERR-022: WordPress 6.7+ & WordPress 7.0 DataForm Post Summary renders Date -> Immediately.
      // IMPORTANT: Skip hover-only opacity:0 buttons inside DataForm rows and match blogMeasure's 6-ancestor visibility gate!
      tagged = await page
        .evaluate((tag: string) => {
          const sidebar = (document.querySelector(".editor-sidebar, .interface-complementary-area, .interface-interface-skeleton__sidebar") || document.body) as HTMLElement;
          const rows = sidebar.querySelectorAll(".editor-post-panel__row, .components-panel__row, .components-h-stack, [class*='dataforms-layouts']");
          for (let i = 0; i < rows.length; i++) {
            const row = rows[i] as HTMLElement;
            const rowText = (row.innerText || "").replace(/\s+/g, " ").trim().toLowerCase();
            if (!rowText || rowText.length > 90) continue;
            if (!/^(date|publish)\b/.test(rowText)) continue;
            // Pick the FIRST genuinely visible (opacity >= 0.05 across 6 ancestors) interactive button or value control in the row
            const cands: (HTMLElement | null)[] = [
              row.querySelector("button") as HTMLElement | null,
              row.querySelector("[role='button']") as HTMLElement | null,
              row.querySelector(".editor-post-panel__row-control, [class*='field-control']") as HTMLElement | null,
              row,
            ];
            for (let c = 0; c < cands.length; c++) {
              const target = cands[c];
              if (!target) continue;
              const r = target.getBoundingClientRect();
              if (r.width < 12 || r.height < 10 || r.height > 90) continue;
              let hidden = false;
              let cur: HTMLElement | null = target;
              for (let k = 0; k < 6 && cur; k++) {
                const cs = window.getComputedStyle(cur);
                if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) { hidden = true; break; }
                cur = cur.parentElement;
              }
              if (hidden) continue;
              target.setAttribute("data-blog-target", tag);
              return true;
            }
          }
          // Version-agnostic fallback: match the compact visible "Immediately" control
          const all = sidebar.querySelectorAll("button, [role='button'], span, div, p, dd, a");
          let textFallback: HTMLElement | null = null;
          for (let i = 0; i < all.length; i++) {
            const el = all[i] as HTMLElement;
            const aria = (el.getAttribute("aria-label") || "").trim().toLowerCase();
            const txt = (el.innerText || "").replace(/\s+/g, " ").trim().toLowerCase();
            const isMatch = txt === "immediately" || /^change (date|publish)/.test(aria);
            if (!isMatch) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 20 || r.height < 10 || r.height > 70) continue;
            let hidden = false;
            let cur: HTMLElement | null = el;
            for (let k = 0; k < 6 && cur; k++) {
              const cs = window.getComputedStyle(cur);
              if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) { hidden = true; break; }
              cur = cur.parentElement;
            }
            if (hidden) continue;
            const btn = el.closest("button, [role='button']") as HTMLElement | null;
            if (btn && sidebar.contains(btn)) {
              const br = btn.getBoundingClientRect();
              let btnHidden = false;
              let bcur: HTMLElement | null = btn;
              for (let k = 0; k < 6 && bcur; k++) {
                const bcs = window.getComputedStyle(bcur);
                if (bcs.display === "none" || bcs.visibility === "hidden" || parseFloat(bcs.opacity === "" ? "1" : bcs.opacity) < 0.05) { btnHidden = true; break; }
                bcur = bcur.parentElement;
              }
              if (!btnHidden && br.width >= 20 && br.height >= 12 && br.height <= 70) {
                btn.setAttribute("data-blog-target", tag);
                return true;
              }
            }
            if (el.children.length <= 2) {
              textFallback = el;
            }
          }
          if (textFallback) {
            textFallback.setAttribute("data-blog-target", tag);
            return true;
          }
          // Last-resort Date label row walk (when post already has a custom date instead of "Immediately")
          for (let i = 0; i < all.length; i++) {
            const el = all[i] as HTMLElement;
            if (el.children.length > 0) continue;
            const txt = (el.innerText || "").replace(/\s+/g, " ").trim().toLowerCase();
            if (txt !== "date" && txt !== "publish") continue;
            const er = el.getBoundingClientRect();
            if (er.width < 12 || er.width > 120 || er.height < 8 || er.height > 40) continue;
            let host: HTMLElement | null = el.parentElement;
            for (let d = 0; d < 3 && host && host !== sidebar; d++) {
              const hr = host.getBoundingClientRect();
              const htxt = (host.innerText || "").replace(/\s+/g, " ").trim();
              if (hr.width >= 120 && hr.height >= 18 && hr.height <= 75 && htxt.length > txt.length && htxt.length < 90) {
                let hHidden = false;
                let hcur: HTMLElement | null = host;
                for (let k = 0; k < 6 && hcur; k++) {
                  const hcs = window.getComputedStyle(hcur);
                  if (hcs.display === "none" || hcs.visibility === "hidden" || parseFloat(hcs.opacity === "" ? "1" : hcs.opacity) < 0.05) { hHidden = true; break; }
                  hcur = hcur.parentElement;
                }
                if (!hHidden) {
                  host.setAttribute("data-blog-target", tag);
                  return true;
                }
              }
              host = host.parentElement;
            }
          }
          return false;
        }, stepKey)
        .catch(() => false);
    }
    if (!tagged) {
      process.stdout.write(`[section-4-blog:prepare:${stepKey}] Publish timing control not found\n`);
    } else {
      const info = await page.evaluate(() => {
        const el = document.querySelector('[data-blog-target="scheduling"]') as HTMLElement | null;
        if (!el) return "missing";
        const r = el.getBoundingClientRect();
        return `${el.tagName}.${String(el.className || "").split(" ")[0]} "${(el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 30)}" (${Math.round(r.width)}x${Math.round(r.height)})`;
      }).catch(() => "err");
      process.stdout.write(`[section-4-blog:prepare:${stepKey}] tagged Publish timing control (${info})\n`);
    }
    return;
  }

  if (stepKey === "excerpt") {
    await scrollPostSidebar(page, false);
    let tagged = await tagBlogTarget(page, ".editor-post-excerpt__dropdown button, .editor-post-excerpt button", stepKey);
    if (!tagged) {
      // ERR-022: WordPress 6.7+ & WordPress 7.0 DataForm Post Summary renders Excerpt -> "(no excerpt)" / "Add an excerpt…"
      // Skip hover-only opacity:0 buttons and enforce blogMeasure's 6-ancestor visibility gate!
      tagged = await page
        .evaluate((tag: string) => {
          const sidebar = (document.querySelector(".editor-sidebar, .interface-complementary-area, .interface-interface-skeleton__sidebar") || document.body) as HTMLElement;
          const rows = sidebar.querySelectorAll(".editor-post-panel__row, .components-panel__row, .editor-post-excerpt__dropdown, [class*='dataforms-layouts'], .editor-post-summary > div, .editor-post-summary button");
          for (let i = 0; i < rows.length; i++) {
            const row = rows[i] as HTMLElement;
            const txt = (row.innerText || "").replace(/\s+/g, " ").trim().toLowerCase();
            if (!txt || txt.length > 100) continue;
            if (txt !== "excerpt" && txt !== "add an excerpt…" && txt !== "add an excerpt..." && !/^excerpt\b/.test(txt) && txt.indexOf("(no excerpt)") === -1) {
              continue;
            }
            const cands: (HTMLElement | null)[] = [
              row.querySelector("button") as HTMLElement | null,
              row.querySelector("[role='button']") as HTMLElement | null,
              row,
            ];
            for (let c = 0; c < cands.length; c++) {
              const target = cands[c];
              if (!target) continue;
              const r = target.getBoundingClientRect();
              if (r.width < 12 || r.height < 10 || r.height > 120) continue;
              let hidden = false;
              let cur: HTMLElement | null = target;
              for (let k = 0; k < 6 && cur; k++) {
                const cs = window.getComputedStyle(cur);
                if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) { hidden = true; break; }
                cur = cur.parentElement;
              }
              if (hidden) continue;
              target.setAttribute("data-blog-target", tag);
              return true;
            }
          }
          // Version-agnostic fallback: locate visible "(no excerpt)" / "Add an excerpt" or the compact "Excerpt" field block
          const all = sidebar.querySelectorAll("button, [role='button'], div, span, p, dd");
          for (let i = 0; i < all.length; i++) {
            const el = all[i] as HTMLElement;
            if (el.children.length > 2) continue;
            const txt = (el.innerText || "").replace(/\s+/g, " ").trim().toLowerCase();
            if (txt !== "(no excerpt)" && txt !== "add an excerpt…" && txt !== "add an excerpt..." && txt !== "add an excerpt") continue;
            const r = el.getBoundingClientRect();
            if (r.width < 20 || r.height < 10 || r.height > 90) continue;
            let hidden = false;
            let cur: HTMLElement | null = el;
            for (let k = 0; k < 6 && cur; k++) {
              const cs = window.getComputedStyle(cur);
              if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) { hidden = true; break; }
              cur = cur.parentElement;
            }
            if (hidden) continue;
            const btn = el.closest("button, [role='button']") as HTMLElement | null;
            if (btn && sidebar.contains(btn) && btn.getBoundingClientRect().height <= 100) {
              let bHidden = false;
              let bcur: HTMLElement | null = btn;
              for (let k = 0; k < 6 && bcur; k++) {
                const bcs = window.getComputedStyle(bcur);
                if (bcs.display === "none" || bcs.visibility === "hidden" || parseFloat(bcs.opacity === "" ? "1" : bcs.opacity) < 0.05) { bHidden = true; break; }
                bcur = bcur.parentElement;
              }
              if (!bHidden) {
                btn.setAttribute("data-blog-target", tag);
                return true;
              }
            }
            let host: HTMLElement | null = el.parentElement;
            for (let d = 0; d < 3 && host && host !== sidebar; d++) {
              const hr = host.getBoundingClientRect();
              const htxt = (host.innerText || "").replace(/\s+/g, " ").trim().toLowerCase();
              if (htxt.indexOf("excerpt") !== -1 && htxt.length < 120 && hr.height >= 24 && hr.height <= 100) {
                let hHidden = false;
                let hcur: HTMLElement | null = host;
                for (let k = 0; k < 6 && hcur; k++) {
                  const hcs = window.getComputedStyle(hcur);
                  if (hcs.display === "none" || hcs.visibility === "hidden" || parseFloat(hcs.opacity === "" ? "1" : hcs.opacity) < 0.05) { hHidden = true; break; }
                  hcur = hcur.parentElement;
                }
                if (!hHidden) {
                  host.setAttribute("data-blog-target", tag);
                  return true;
                }
              }
              host = host.parentElement;
            }
            el.setAttribute("data-blog-target", tag);
            return true;
          }
          for (let i = 0; i < all.length; i++) {
            const el = all[i] as HTMLElement;
            if (el.children.length > 0) continue;
            const txt = (el.innerText || "").replace(/\s+/g, " ").trim().toLowerCase();
            if (txt !== "excerpt") continue;
            const er = el.getBoundingClientRect();
            if (er.width < 12 || er.width > 140 || er.height < 8 || er.height > 40) continue;
            let host: HTMLElement | null = el.parentElement;
            for (let d = 0; d < 3 && host && host !== sidebar; d++) {
              const hr = host.getBoundingClientRect();
              const htxt = (host.innerText || "").replace(/\s+/g, " ").trim();
              if (hr.width >= 80 && hr.height >= 20 && hr.height <= 100 && htxt.length < 120) {
                let hHidden = false;
                let hcur: HTMLElement | null = host;
                for (let k = 0; k < 6 && hcur; k++) {
                  const hcs = window.getComputedStyle(hcur);
                  if (hcs.display === "none" || hcs.visibility === "hidden" || parseFloat(hcs.opacity === "" ? "1" : hcs.opacity) < 0.05) { hHidden = true; break; }
                  hcur = hcur.parentElement;
                }
                if (!hHidden) {
                  host.setAttribute("data-blog-target", tag);
                  return true;
                }
              }
              host = host.parentElement;
            }
          }
          return false;
        }, stepKey)
        .catch(() => false);
    }
    if (!tagged) {
      await scrollPanelIntoView(page, "Excerpt");
      tagged = await tagBlogTarget(page, "button.components-panel__body-toggle", stepKey, "Excerpt");
    }
    if (!tagged) {
      process.stdout.write(`[section-4-blog:prepare:${stepKey}] Excerpt control not found\n`);
    } else {
      const info = await page.evaluate(() => {
        const el = document.querySelector('[data-blog-target="excerpt"]') as HTMLElement | null;
        if (!el) return "missing";
        const r = el.getBoundingClientRect();
        return `${el.tagName}.${String(el.className || "").split(" ")[0]} "${(el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 30)}" (${Math.round(r.width)}x${Math.round(r.height)})`;
      }).catch(() => "err");
      process.stdout.write(`[section-4-blog:prepare:${stepKey}] tagged Excerpt control (${info})\n`);
    }
    return;
  }

  throw new Error(`section-4-blog: unknown step "${stepKey}"`);
}

export interface BlogAnnotationResult {
  count: number;
  labels: string[];
}

interface BlogBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function blogMeasure(page: Page, stepKey: string): Promise<BlogBox | null> {
  return page.evaluate((key: string) => {
    const el = document.querySelector('[data-blog-target="' + key + '"]') as HTMLElement | null;
    if (!el) return null;
    let hidden = false;
    let cur: HTMLElement | null = el;
    for (let k = 0; k < 6 && cur; k++) {
      const cs = window.getComputedStyle(cur);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) {
        hidden = true;
        break;
      }
      cur = cur.parentElement;
    }
    if (hidden) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return null;
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, stepKey).catch(() => null);
}

/**
 * Single-target box plus a straight pointer. Sidebar controls get a pointer
 * from the canvas on their left; the left admin menu and the list button get
 * one on their right. Small sidebar rows (Publish: Immediately) use a short
 * pointer in the right margin so the shaft never covers a label.
 */
export async function annotateBlogStep(page: Page, stepKey: string): Promise<BlogAnnotationResult> {
  const labels: Record<string, string> = {
    "all-posts": "All Posts",
    "add-post": "Add Post",
    "post-settings": "Post Settings",
    categories: "Categories",
    tags: "Tags",
    "featured-image": "Featured Image",
    scheduling: "Scheduling",
    excerpt: "Post Excerpt",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-4-blog: unknown step "${stepKey}"`);
  await clearBlogAnnotations(page);
  const hit = await blogMeasure(page, stepKey);
  if (!hit) {
    if (stepKey === "featured-image") {
      process.stdout.write(`[section-4-blog:annotate:${stepKey}] site has no Featured image option; skipping step cleanly\n`);
      return { count: 0, labels: ["__SKIP_NO_FEATURED_IMAGE__"] };
    }
    process.stdout.write(`[section-4-blog:annotate:${stepKey}] target stamp missing or hidden\n`);
    return { count: 0, labels: [] };
  }
  const vp = page.viewportSize();
  const vw = vp?.width ?? 1440;
  const vh = vp?.height ?? 1000;
  if (hit.x >= vw || hit.y >= vh || hit.x + hit.width <= 0 || hit.y + hit.height <= 0) {
    process.stdout.write(`[section-4-blog:annotate:${stepKey}] target is off-screen\n`);
    return { count: 0, labels: [] };
  }

  const boxLeft = Math.max(0, hit.x - 2);
  const boxTop = Math.max(0, hit.y - 2);
  const boxRight = Math.min(vw, hit.x + hit.width + 2);
  const boxBottom = Math.min(vh, hit.y + hit.height + 2);
  const full = { left: boxLeft, top: boxTop, width: boxRight - boxLeft, height: boxBottom - boxTop };

  const gap = 8;
  const leftSpace = hit.x;
  const rightSpace = vw - (hit.x + hit.width);
  const belowSpace = vh - (hit.y + hit.height);
  const aboveSpace = hit.y;
  const centerX = hit.x + hit.width / 2;
  const centerY = hit.y + hit.height / 2;
  let aw = 100;
  let ah = 28;
  let ax = 0;
  let ay = 0;
  let direction: "left" | "right" | "up" | "down" | "" = "";
  const sidebarTarget = hit.x >= vw * 0.76;
  const fullWidthSidebar = sidebarTarget && hit.width >= 200;

  if (hit.y < 110 && hit.x >= vw * 0.7 && belowSpace >= 52 + gap + 4) {
    // Top-bar icon (exact Settings): point up from the empty area below it
    // rather than crossing Save draft, the sidebar icon, or Publish.
    aw = 28;
    ah = 52;
    direction = "up";
    ax = centerX - aw / 2;
    ay = hit.y + hit.height + gap;
  } else if (rightSpace >= aw + gap + 4 && !fullWidthSidebar) {
    direction = "left";
    ax = hit.x + hit.width + gap;
    ay = centerY - ah / 2;
  } else if (sidebarTarget && !fullWidthSidebar && rightSpace >= 56) {
    // A short pointer in the sidebar's right margin: it points left at the
    // small control without crossing the row label on its left.
    aw = Math.min(60, rightSpace - 6);
    direction = "left";
    ax = hit.x + hit.width + 4;
    ay = centerY - ah / 2;
  } else if (leftSpace >= aw + gap + 4) {
    // Pointer sits in the canvas, to the left of a full-width sidebar
    // control, and points right at the box. Never crosses a row label.
    direction = "right";
    ax = hit.x - gap - aw;
    ay = centerY - ah / 2;
  } else if (rightSpace >= 56) {
    aw = Math.min(60, rightSpace - 6);
    direction = "left";
    ax = hit.x + hit.width + 4;
    ay = centerY - ah / 2;
  } else if (belowSpace >= 52 + gap + 4) {
    aw = 28;
    ah = 52;
    direction = "up";
    ax = centerX - aw / 2;
    ay = hit.y + hit.height + gap;
  } else if (aboveSpace >= 52 + gap + 4) {
    aw = 28;
    ah = 52;
    direction = "down";
    ax = centerX - aw / 2;
    ay = hit.y - gap - ah;
  }

  ax = Math.max(4, Math.min(ax, vw - aw - 4));
  ay = Math.max(4, Math.min(ay, vh - ah - 4));

  await page.evaluate(({ b, a, dir }: { b: { left: number; top: number; width: number; height: number }; a: { x: number; y: number; w: number; h: number }; dir: string }) => {
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();
    const boxEl = document.createElement("div");
    boxEl.className = "guidebook-annotation-box";
    boxEl.setAttribute("style", "position:fixed;box-sizing:border-box;top:" + Math.round(b.top) + "px;left:" + Math.round(b.left) + "px;width:" + Math.round(b.width) + "px;height:" + Math.round(b.height) + "px;border:2.5px solid #e11d48;border-radius:6px;background-color:rgba(225, 29, 72, 0.08);box-shadow:0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25);pointer-events:none;z-index:999999;");
    document.body.appendChild(boxEl);
    if (!dir) return;
    const ac = "#e11d48";
    const open = '<svg xmlns="http://www.w3.org/2000/svg" class="guidebook-annotation-badge" style="position:fixed;overflow:visible;pointer-events:none;z-index:1000000;';
    const close = "</svg>";
    const aw = Math.round(a.w);
    const ah = Math.round(a.h);
    const cx = aw / 2;
    const cy = ah / 2;
    let arrow = "";
    if (dir === "left") {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + (aw - 2) + '" y1="' + cy + '" x2="22" y2="' + cy + '" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + (aw - 2) + '" y1="' + cy + '" x2="22" y2="' + cy + '" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M4,' + cy + ' L22,' + (cy - 9) + ' L22,' + (cy + 9) + ' Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else if (dir === "right") {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="2" y1="' + cy + '" x2="' + (aw - 22) + '" y2="' + cy + '" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="2" y1="' + cy + '" x2="' + (aw - 22) + '" y2="' + cy + '" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M' + (aw - 4) + ',' + cy + ' L' + (aw - 22) + ',' + (cy - 9) + ' L' + (aw - 22) + ',' + (cy + 9) + ' Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else if (dir === "up") {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + cx + '" y1="' + (ah - 2) + '" x2="' + cx + '" y2="22" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + cx + '" y1="' + (ah - 2) + '" x2="' + cx + '" y2="22" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M' + cx + ',4 L' + (cx - 9) + ',22 L' + (cx + 9) + ',22 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + cx + '" y1="2" x2="' + cx + '" y2="' + (ah - 22) + '" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + cx + '" y1="2" x2="' + cx + '" y2="' + (ah - 22) + '" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M' + cx + ',' + (ah - 4) + ' L' + (cx - 9) + ',' + (ah - 22) + ' L' + (cx + 9) + ',' + (ah - 22) + ' Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    }
    if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
  }, { b: full, a: { x: ax, y: ay, w: aw, h: ah }, dir: direction });

  return { count: 1, labels: [label] };
}

/** Admin screenshots mask the account menu, the All Posts author link, and
 * the editor's Author row so no client login is baked into a figure. Masking
 * only the list's author link keeps the row readable; masking the whole
 * column would leave a distracting gray block. */
export async function captureBlogScreenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
  const masks: Locator[] = [...(mask ?? [])];
  const account = page.locator("#wp-admin-bar-my-account");
  if (await account.count().catch(() => 0)) masks.push(account);
  const authorLinks = page.locator("#the-list .column-author a");
  if (await authorLinks.count().catch(() => 0)) {
    masks.push(authorLinks);
  } else {
    const authorCells = page.locator("#the-list .column-author").filter({ hasText: "@" });
    if (await authorCells.count().catch(() => 0)) masks.push(authorCells);
  }
  const editorAuthor = page.locator(".editor-post-panel__row-control").filter({ hasText: "@" });
  if (await editorAuthor.count().catch(() => 0)) masks.push(editorAuthor);

  const attempts = [15000, 10000, 8000];
  for (let i = 0; i < attempts.length; i++) {
    try {
      return await page.screenshot({
        type: "png",
        fullPage: false,
        animations: "disabled",
        ...(masks.length > 0 ? { mask: masks, maskColor: "#64748b" } : {}),
        timeout: attempts[i],
      });
    } catch {
      await page.waitForTimeout(1000).catch(() => undefined);
    }
  }
  return null;
}

/** Clear annotations. The temporary auto-draft is intentionally left for
 * WordPress's own auto-draft cleanup; it is never saved, published, or
 * listed, and no live content is modified. */
export async function restoreBlogStep(page: Page, stepKey: string): Promise<void> {
  await clearBlogTargets(page);
  await clearBlogAnnotations(page);
  await parkBlogMouse(page);
  if (stepKey === "excerpt") {
    const id = draftByPage.get(page);
    if (id) {
      process.stdout.write(`[section-4-blog:restore:${stepKey}] temporary auto-draft ${id} left for WordPress cleanup; nothing published or saved\n`);
    }
  }
}

export interface BlogRenderArgs {
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

export function renderBlogSection(args: BlogRenderArgs): string {
  const { steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 15. Blog Posts\n\n`;
  md += `Posts are dated articles for news, guides, and updates. Pages are for permanent content. If this site does not publish articles, skip this chapter.\n\n`;
  md += `> Start with a blank draft when you practise. Nothing is visible to visitors until you click Publish, and your existing posts are not changed.\n\n`;
  const keys: BlogStepKey[] = ["all-posts", "add-post", "post-settings", "categories", "tags", "featured-image", "scheduling", "excerpt"];
  const fallbackLabels = ["All Posts", "Add Post", "Post Settings", "Categories", "Tags", "Featured Image", "Scheduling", "Post Excerpt"];
  const hasOtherEditorShots = Boolean(
    byId.get("blog-scheduling")?.screenshotUrl ||
      byId.get("blog-excerpt")?.screenshotUrl ||
      byId.get("blog-categories")?.screenshotUrl,
  );
  let renderedFeaturedImage = false;
  let subIdx = 1;
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`blog-${keys[i]}`);
    if (
      keys[i] === "featured-image" &&
      (step?.notApplicable ||
        step?.step.labels?.includes("__SKIP_NO_FEATURED_IMAGE__") ||
        ((!step || !step.screenshotUrl) && hasOtherEditorShots))
    ) {
      continue;
    }
    if (keys[i] === "featured-image") renderedFeaturedImage = true;
    const label = step?.step.labels?.join(" + ") || fallbackLabels[i];
    const num = `15.${subIdx++}`;
    md += `### ${num} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, num) || missingNote;
  }
  const checkItems = renderedFeaturedImage
    ? "title, text, featured image, category, tags, and excerpt"
    : "title, text, category, tags, and excerpt";
  md += `\n**Before you publish.** Preview the post first and check the ${checkItems}. Click **Save draft** if you need to stop and finish later. When everything is ready, click **Publish**, then open the live post and check it as a visitor. If a change does not appear on the live site, purge the cache in **LiteSpeed Cache → Purge All** (or your caching plugin) and reload the page.\n`;
  return md;
}

export const blogSection: SectionModule = {
  id: "section-4-blog",
  title: "Blog Posts",
  guideTitle: "15. Blog Posts",
  tocLine: `- [15. Blog Posts](#15-blog-posts)`,
  takes: [{ key: "steps", slot: "blog", match: (s) => isBlogStep(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderBlogSection({
      steps: taken.steps,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildBlogSteps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isBlogStep(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isBlogStep(s.step));
  },
};
