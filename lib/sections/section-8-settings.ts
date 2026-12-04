import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import { dismissBlockingModals } from "./editor-recovery";
import type { SectionModule } from "./types";

/**
 * Section 8 Settings & Site Health — the Settings menu, the core option
 * screens, and the read-only Site Health status summary (section-8-settings.ts).
 *
 * Every figure is pre-click: the box lands on the page or control the reader
 * should review. The scan never presses Save Changes, toggles a setting,
 * saves a permalink structure, creates or publishes a privacy policy page,
 * starts a new Site Health check, opens the Site Health Info tab, or copies
 * site information. Site Health itself refreshes automatically on load; its
 * background result POST is blocked by the scan's read-only guards, and the
 * page is allowed to settle before the figure is taken.
 *
 * gx field check 2026-10-21 (WordPress 7.1.3, Astra):
 * - Settings is `#menu-settings > a`; the top-level link is enough because
 *   each option screen gets its own figure.
 * - General Settings uses `#blogname` for Site Title; the administration
 *   email field is `#new_admin_email` in this WordPress version (not
 *   `#admin_email`) and is masked in the figure.
 * - Writing, Reading, and Media use the first core `.form-table` on the
 *   screen. Permalinks uses `.form-table.permalink-structure`, which keeps
 *   the structure choices and warnings together.
 * - Discussion's first fieldset is the short "Default post settings" group;
 *   the wider comment, moderation, and avatar sections stay below the fold.
 * - Privacy renders outside `.wrap`; its main panel is `.privacy-settings-body`.
 * - Site Health's status panel is `.health-check-body`; the loading marker is
 *   `.site-health-progress-wrapper.loading`. On gx it clears after about
 *   10 seconds even when the result POST is blocked.
 */

export const SETTINGS_SECTION_TITLE = "19. Settings & Site Health";

const SETTINGS_STEPS = [
  "open",
  "general",
  "writing",
  "reading",
  "discussion",
  "media",
  "permalinks",
  "privacy",
  "site-health",
] as const;

type SettingsStepKey = (typeof SETTINGS_STEPS)[number];

interface SettingsStepMeta {
  key: SettingsStepKey;
  title: string;
  heading: string;
  instruction: string;
  selector: string;
  label: string;
  callout: string;
  urlPath: string;
  prepareBeforeAnalysis?: boolean;
}

const SETTINGS_STEP_META: SettingsStepMeta[] = [
  {
    key: "open",
    title: "Settings Menu",
    heading: "Open Settings",
    instruction:
      "In the left admin menu, open Settings [Settings] to see the site-wide options that affect every page and every visitor.",
    selector: "#menu-settings > a",
    label: "Settings",
    callout:
      "Only Administrators can open Settings. Several options here change the whole site at once, so review before you change anything.",
    urlPath: "options-general.php",
  },
  {
    key: "general",
    title: "General Settings",
    heading: "Review General Settings",
    instruction:
      "General Settings holds the Site Title, Tagline, WordPress Address, Site Address, Administration Email Address, and Membership rules. Review them; do not change either address without the developer.",
    selector: "#blogname",
    label: "Site Title",
    callout:
      "The WordPress Address and Site Address are the site's technical home. Changing either can break sign-in and every link. The Administration Email Address receives security notices and password resets.",
    urlPath: "options-general.php",
  },
  {
    key: "writing",
    title: "Writing Settings",
    heading: "Review Writing Settings",
    instruction:
      "Writing Settings sets the default category and default format for new posts, plus the optional Post via email settings. These are defaults for future content, not edits to existing posts.",
    selector: "#wpbody-content form .form-table",
    label: "Writing Settings",
    callout:
      "The default category is used when a writer does not choose one. Keep a clear, broad category as the default; do not create duplicate categories to make a post fit.",
    urlPath: "options-writing.php",
  },
  {
    key: "reading",
    title: "Reading Settings",
    heading: "Review Reading Settings",
    instruction:
      "Reading Settings decides whether the homepage shows the latest posts or a static page, how many posts each feed contains, and whether search engines are discouraged from indexing the site.",
    selector: "#wpbody-content form .form-table",
    label: "Reading Settings",
    callout:
      "A static homepage is a page, not a menu item. If the homepage setting points to the wrong page, the live site changes immediately after Save Changes. Search engine visibility is a switch, not a guarantee.",
    urlPath: "options-reading.php",
  },
  {
    key: "discussion",
    title: "Discussion Settings",
    heading: "Review Discussion Settings",
    instruction:
      "Discussion Settings controls how comments behave: default post settings, comment moderation, notifications, and avatars. The first group sets the defaults for new posts.",
    selector: "#wpbody-content form fieldset",
    label: "Discussion Settings",
    callout:
      "Moderation settings decide which comments wait for approval. Tightening them can hide a real comment until someone reviews it; loosening them can publish spam. Review the policy before changing it.",
    urlPath: "options-discussion.php",
  },
  {
    key: "media",
    title: "Media Settings",
    heading: "Review Media Settings",
    instruction:
      "Media Settings sets the maximum dimensions WordPress uses for thumbnail, medium, and large images. It affects future uploads and the extra sizes WordPress generates; existing files keep their current dimensions.",
    selector: "#wpbody-content form .form-table",
    label: "Media Settings",
    callout:
      "Changing image sizes does not shrink files already in the Media Library. Regenerating thumbnails is a separate maintenance task; do not run it during a routine settings review.",
    urlPath: "options-media.php",
  },
  {
    key: "permalinks",
    title: "Permalink Settings",
    heading: "Review Permalink Settings",
    instruction:
      "Permalink Settings controls the URL shape for posts, pages, categories, and tags. Keep the current structure unless the site owner and developer have planned the change and its redirects.",
    selector: "#wpbody-content form .form-table.permalink-structure",
    label: "Permalink Settings",
    callout:
      "Changing the permalink structure changes every link and can break search results, bookmarks, and links in emails. A warning about .htaccess or rewrite rules must be resolved with the host, not ignored.",
    urlPath: "options-permalink.php",
  },
  {
    key: "privacy",
    title: "Privacy Settings",
    heading: "Review Privacy Settings",
    instruction:
      "Privacy Settings shows the current Privacy Policy page or offers to create a draft. Review which page is selected; do not publish a new policy page until the owner has approved the wording.",
    selector: ".privacy-settings-body",
    label: "Privacy Settings",
    callout:
      "A privacy policy is a legal page, not filler content. If the page is missing or out of date, ask the site owner to approve the wording and the publication date.",
    urlPath: "options-privacy.php",
  },
  {
    key: "site-health",
    title: "Site Health Status",
    heading: "Review Site Health Status",
    instruction:
      "Site Health Status summarizes WordPress, PHP, security, and performance checks. Read critical issues first, then recommended improvements; do not press Run site health check again or Copy site info unless support asks you to.",
    selector: ".health-check-body",
    label: "Site Health Status",
    callout:
      "Site Health is a diagnostic screen. Do not install plugins, remove themes, or change PHP because of a recommendation until the developer reviews it. The Info tab can expose server and account details, so this chapter stays on Status.",
    urlPath: "site-health.php",
    prepareBeforeAnalysis: true,
  },
];

/** True only for this module's own steps; legacy settings plans stay unowned. */
export function isSettingsStep(step: PlanStep): boolean {
  return step.id.startsWith("settings-");
}

export function settingsStepKeys(): SettingsStepKey[] {
  return SETTINGS_STEP_META.map((meta) => meta.key);
}

export const buildSettingsSteps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps = SETTINGS_STEP_META.map((meta) => {
    const step: PlanStep = {
      id: `settings-${meta.key}`,
      stepNumber: i++,
      sectionTitle: SETTINGS_SECTION_TITLE,
      title: meta.title,
      instruction: meta.instruction,
      urlPath: meta.urlPath,
      // Pre-click figures share admin screens. "click" marks them exempt from
      // the scan's one-screen-per-signature dedupe; without targetSelector the
      // runner only navigates and prepares.
      action: "click",
      highlightSelectors: [meta.selector],
      labels: [meta.label],
      figureCaption: `Figure ${i} — ${meta.title}`,
      calloutNote: meta.callout,
      preferPlanHighlights: true,
      ...(meta.prepareBeforeAnalysis ? { prepareBeforeAnalysis: true } : {}),
    };
    // Keep the caption number aligned with the step number after i++.
    step.figureCaption = `Figure ${step.stepNumber} — ${meta.title}`;
    return step;
  });
  return { steps, nextIndex: i };
};

const settingsDialogPages = new WeakSet<Page>();

function ensureSettingsDialogHandler(page: Page): void {
  if (settingsDialogPages.has(page)) return;
  settingsDialogPages.add(page);
  page.on("dialog", async (dialog) => {
    if (dialog.type() === "beforeunload") {
      await dialog.accept().catch(() => undefined);
    } else {
      await dialog.dismiss().catch(() => undefined);
    }
  });
}

async function parkSettingsMouse(page: Page): Promise<void> {
  await page.mouse.move(720, 500).catch(() => undefined);
  await page.waitForTimeout(250);
}

function adminBase(page: Page): string {
  try {
    const current = page.url();
    const subMatch = current.match(/^(https?:\/\/.*?\/wp-admin\/)/i);
    if (subMatch) return subMatch[1];
    return `${new URL(current).origin}/wp-admin/`;
  } catch {
    return "/wp-admin/";
  }
}

function isSettingsPageUrl(page: Page, urlPath: string): boolean {
  try {
    const wanted = new URL(urlPath, "https://example.test/wp-admin/").pathname;
    return new URL(page.url()).pathname.endsWith(wanted);
  } catch {
    return false;
  }
}

async function clearSettingsTargets(page: Page): Promise<void> {
  await page.evaluate(() => {
    const stale = document.querySelectorAll("[data-settings-target]");
    for (let i = 0; i < stale.length; i++) stale[i].removeAttribute("data-settings-target");
  }).catch(() => undefined);
}

async function clearSettingsAnnotations(page: Page): Promise<void> {
  await page.evaluate(() => {
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();
  }).catch(() => undefined);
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

export async function waitForSettingsStable(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const bar = document.querySelector("#wpadminbar");
    const menu = document.querySelector("#adminmenu");
    if (!bar || !menu) return false;
    return Boolean(
      document.querySelector("#menu-settings, #wpbody-content .wrap, .privacy-settings-body, .health-check-body"),
    );
  }, { timeout: 25000 }).catch(() => undefined);
  await page.waitForTimeout(700);
}

const SETTINGS_CAPTURE_STYLE_ID = "guidebook-settings-capture-style";

/**
 * Hide only success/info page-level notices. Warnings and errors stay, and
 * anything mentioning permalinks, .htaccess, rewrite rules, Site Health, or
 * a critical/warning condition is preserved even when a plugin omitted the
 * standard notice class. This keeps the permalink warning requirement true.
 */
async function cleanSettingsChrome(page: Page): Promise<void> {
  await page.evaluate((styleId: string) => {
    const existing = document.getElementById(styleId);
    if (existing) existing.remove();
    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = [
      ".wrap > .notice:not(.notice-error):not(.notice-warning):not(.error),",
      ".wrap > .updated:not(.notice-error):not(.notice-warning):not(.error),",
      "#wpbody-content > .notice:not(.notice-error):not(.notice-warning):not(.error),",
      "#wpbody-content > .updated:not(.notice-error):not(.notice-warning):not(.error) {",
      "  display: none !important;",
      "}",
    ].join("\n");
    document.head.appendChild(style);

    // A plain `.notice` without a warning class may still be the permalink
    // warning on a host with custom rewrite rules. Keep the meaningful ones.
    const notices = document.querySelectorAll(
      ".wrap > .notice, .wrap > .updated, #wpbody-content > .notice, #wpbody-content > .updated",
    );
    for (let i = 0; i < notices.length; i++) {
      const el = notices[i] as HTMLElement;
      const cls = String(el.className || "").toLowerCase();
      const text = (el.innerText || "").toLowerCase();
      if (/notice-(error|warning)/.test(cls) || /(^|\s)error(\s|$)/.test(cls)) continue;
      if (/permalink|htaccess|rewrite|site health|critical|warning/.test(text)) continue;
      el.style.display = "none";
    }
  }, SETTINGS_CAPTURE_STYLE_ID).catch(() => undefined);
  await page.waitForTimeout(250);
}

async function restoreSettingsChrome(page: Page): Promise<void> {
  await page.evaluate((styleId: string) => {
    const style = document.getElementById(styleId);
    if (style) style.remove();
  }, SETTINGS_CAPTURE_STYLE_ID).catch(() => undefined);
}

/**
 * Keep the target below the 32px admin bar and above the bottom edge. A
 * target taller than the available window is aligned to the top; the
 * annotator then fails loud instead of drawing a clipped box.
 */
async function scrollSettingsTargetIntoView(page: Page, stepKey: string): Promise<void> {
  await page.evaluate(({ key, topClearance, bottomClearance }: { key: string; topClearance: number; bottomClearance: number }) => {
    const el = document.querySelector(`[data-settings-target="${key}"]`) as HTMLElement | null;
    if (!el) return;
    const topBoundary = topClearance;
    const bottomBoundary = window.innerHeight - bottomClearance;
    const available = bottomBoundary - topBoundary;
    if (available < 80) return;
    const r = el.getBoundingClientRect();
    let delta = 0;
    if (r.height <= 240) {
      // Small controls read better near the top than squeezed against the
      // bottom edge. Large tables use whichever edge needs the least move.
      if (r.top < topBoundary || r.bottom > bottomBoundary) delta = r.top - topBoundary;
    } else if (r.height <= available) {
      if (r.top < topBoundary) delta = r.top - topBoundary;
      else if (r.bottom > bottomBoundary) delta = r.bottom - bottomBoundary;
    } else {
      delta = r.top - topBoundary;
    }
    if (Math.abs(delta) > 2) {
      window.scrollTo(0, Math.max(0, window.scrollY + delta));
    }
  }, { key: stepKey, topClearance: 72, bottomClearance: 24 }).catch(() => undefined);
  await page.waitForTimeout(350);
}

async function tagSettingsTarget(
  page: Page,
  selector: string,
  key: string,
  exactText?: string,
): Promise<boolean> {
  return page.evaluate(({ sel, tag, exact }: { sel: string; tag: string; exact?: string }) => {
    const els = document.querySelectorAll(sel);
    for (let i = 0; i < els.length; i++) {
      const el = els[i] as HTMLElement;
      const text = (el.innerText || "").replace(/\s+/g, " ").trim();
      if (exact && text.toLowerCase() !== exact.toLowerCase()) continue;
      const cs = window.getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      el.setAttribute("data-settings-target", tag);
      return true;
    }
    return false;
  }, { sel: selector, tag: key, exact: exactText }).catch(() => false);
}

async function goSettingsPage(page: Page, urlPath: string): Promise<boolean> {
  if (!isSettingsPageUrl(page, urlPath)) {
    await page.goto(new URL(urlPath, adminBase(page)).toString(), {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    }).catch(() => undefined);
  }
  await waitForSettingsStable(page);
  await cleanSettingsChrome(page);
  await dismissBlockingModals(page).catch(() => undefined);
  if (!isSettingsPageUrl(page, urlPath)) {
    process.stdout.write(`[section-8-settings] Navigation did not reach ${urlPath}; refusing the figure\n`);
    return false;
  }
  const ok = (await page.locator("#wpbody-content").count().catch(() => 0)) > 0;
  if (!ok) process.stdout.write(`[section-8-settings] Settings screen did not expose #wpbody-content (${urlPath})\n`);
  return ok;
}

/**
 * The Site Health status panel is populated by a background check. Wait for
 * its loading marker and header text to clear, but never start a new check.
 * With the scan's read-only POST block the marker still clears on gx (about
 * 10 seconds); if a restricted host hangs past 28s, we skip cleanly.
 */
async function waitForSiteHealthSettled(page: Page): Promise<boolean> {
  const panelVisible = await page
    .waitForSelector(".health-check-body", { state: "visible", timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  if (!panelVisible) return false;
  const settled = await page.waitForFunction(() => {
    const body = document.querySelector(".health-check-body");
    if (!body) return false;
    const loading = document.querySelector(".site-health-progress-wrapper.loading");
    const header = document.querySelector(".health-check-header");
    const headerText = header ? (header.textContent || "") : "";
    return !loading && !/Results are still loading/i.test(headerText);
  }, { timeout: 28000 }).then(() => true).catch(() => false);
  if (!settled) {
    const state = await page.evaluate(() => {
      const marker = document.querySelector(".site-health-progress-wrapper.loading");
      const header = document.querySelector(".health-check-header");
      return {
        marker: Boolean(marker),
        header: ((header && header.textContent) || "").replace(/\s+/g, " ").trim().slice(0, 160),
      };
    }).catch(() => ({ marker: false, header: "" }));
    process.stdout.write(
      `[section-8-settings:site-health] loading did not clear (marker=${state.marker}, header="${state.header}"); skipping figure cleanly\n`,
    );
    return false;
  }
  await page.waitForTimeout(900);
  return true;
}

export async function prepareSettingsStep(page: Page, stepKey: string): Promise<void> {
  ensureSettingsDialogHandler(page);
  await waitForSettingsStable(page);
  await parkSettingsMouse(page);
  await clearSettingsTargets(page);

  if (!SETTINGS_STEPS.includes(stepKey as SettingsStepKey)) {
    throw new Error(`section-8-settings: unknown step "${stepKey}"`);
  }
  await cleanSettingsChrome(page);
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => undefined);

  const meta = SETTINGS_STEP_META.find((entry) => entry.key === stepKey);
  if (!meta) throw new Error(`section-8-settings: missing metadata for "${stepKey}"`);

  if (stepKey === "open") {
    if (!(await goSettingsPage(page, meta.urlPath))) {
      process.stdout.write(`[section-8-settings:prepare:${stepKey}] Settings screen did not load (${meta.urlPath})\n`);
      return;
    }
    await ensureAdminMenuUnfolded(page);
    const tagged = await tagSettingsTarget(page, meta.selector, stepKey);
    if (!tagged) process.stdout.write(`[section-8-settings:prepare:${stepKey}] Settings menu link "${meta.selector}" not found\n`);
    await scrollSettingsTargetIntoView(page, stepKey);
    return;
  }

  if (!(await goSettingsPage(page, meta.urlPath))) {
    process.stdout.write(`[section-8-settings:prepare:${stepKey}] Settings screen did not load (${meta.urlPath})\n`);
    return;
  }

  if (stepKey === "site-health") {
    if (!(await waitForSiteHealthSettled(page))) {
      return;
    }
  }

  let tagged = await tagSettingsTarget(page, meta.selector, stepKey);
  if (!tagged && stepKey === "permalinks") {
    tagged = await tagSettingsTarget(page, "#wpbody-content form .form-table", stepKey);
  }
  if (!tagged && stepKey === "privacy") {
    tagged = await tagSettingsTarget(page, "#wpbody-content .wrap form, #wpbody-content .wrap", stepKey);
  }
  if (!tagged && stepKey === "site-health") {
    tagged = await tagSettingsTarget(page, ".site-health-status", stepKey);
  }
  if (!tagged) {
    process.stdout.write(`[section-8-settings:prepare:${stepKey}] Target "${meta.selector}" not found on ${meta.urlPath}\n`);
    return;
  }
  await scrollSettingsTargetIntoView(page, stepKey);
}

export interface SettingsAnnotationResult {
  count: number;
  labels: string[];
}

interface SettingsBox {
  x: number;
  y: number;
  width: number;
  height: number;
  safeBottom: number;
  belowRoom: number;
}

async function settingsMeasure(page: Page, stepKey: string): Promise<SettingsBox | null> {
  return page.evaluate((key: string) => {
    const el = document.querySelector('[data-settings-target="' + key + '"]') as HTMLElement | null;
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

    const safeBottom = window.innerHeight - 16;
    let belowBoundary = safeBottom;
    let sibling = el.nextElementSibling as HTMLElement | null;
    while (sibling) {
      const cs = window.getComputedStyle(sibling);
      const sr = sibling.getBoundingClientRect();
      if (
        cs.display !== "none" &&
        cs.visibility !== "hidden" &&
        sr.width > 1 &&
        sr.height > 1 &&
        sr.top >= r.bottom - 1
      ) {
        belowBoundary = Math.min(belowBoundary, sr.top);
        break;
      }
      sibling = sibling.nextElementSibling as HTMLElement | null;
    }

    return {
      x: r.x,
      y: r.y,
      width: r.width,
      height: r.height,
      safeBottom,
      belowRoom: Math.max(0, Math.round(belowBoundary - r.bottom)),
    };
  }, stepKey).catch(() => null);
}

type ArrowSide = "left" | "right" | "above" | "below";

/** Draw one red target box and one straight pointer, in the same visual
 * language as the other chapters. */
export async function annotateSettingsStep(page: Page, stepKey: string): Promise<SettingsAnnotationResult> {
  const labels: Record<string, string> = {
    open: "Settings",
    general: "Site Title",
    writing: "Writing Settings",
    reading: "Reading Settings",
    discussion: "Discussion Settings",
    media: "Media Settings",
    permalinks: "Permalink Settings",
    privacy: "Privacy Settings",
    "site-health": "Site Health Status",
  };
  const preferred: Record<string, ArrowSide> = {
    open: "right",
    general: "right",
    writing: "above",
    reading: "above",
    discussion: "above",
    media: "above",
    permalinks: "above",
    privacy: "right",
    "site-health": "right",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-8-settings: unknown step "${stepKey}"`);
  await clearSettingsAnnotations(page);
  await scrollSettingsTargetIntoView(page, stepKey);
  const hit = await settingsMeasure(page, stepKey);
  if (!hit) {
    if (stepKey === "site-health") {
      process.stdout.write(`[section-8-settings:annotate:${stepKey}] Site Health unavailable or did not settle; skipping cleanly\n`);
      return { count: 0, labels: ["__SKIP_NO_SITE_HEALTH__"] };
    }
    process.stdout.write(`[section-8-settings:annotate:${stepKey}] target stamp missing or hidden\n`);
    return { count: 0, labels: [] };
  }
  const vp = page.viewportSize();
  const vw = vp?.width ?? 1440;
  const vh = vp?.height ?? 1000;
  const allowTallClamp =
    stepKey === "writing" ||
    stepKey === "reading" ||
    stepKey === "discussion" ||
    stepKey === "media" ||
    stepKey === "permalinks" ||
    stepKey === "privacy" ||
    stepKey === "site-health";
  const clampedLeft = Math.max(0, hit.x - 2);
  const clampedRight = Math.min(vw - 4, hit.x + hit.width + 2);
  const clampedTop = Math.max(36, hit.y - 2);
  const clampedBottom = Math.min(hit.safeBottom, hit.y + hit.height + 2);
  if (allowTallClamp) {
    if (clampedRight - clampedLeft < 100 || clampedBottom - clampedTop < 60) {
      process.stdout.write(
        `[section-8-settings:annotate:${stepKey}] tall target unusable after clamp ` +
        `(left=${Math.round(clampedLeft)}, right=${Math.round(clampedRight)}, ` +
        `top=${Math.round(clampedTop)}, bottom=${Math.round(clampedBottom)})\n`,
      );
      return { count: 0, labels: [] };
    }
  } else if (
    hit.x < 0 ||
    hit.y < 32 ||
    hit.x + hit.width > vw ||
    hit.y + hit.height > hit.safeBottom
  ) {
    process.stdout.write(
      `[section-8-settings:annotate:${stepKey}] target clipped after scroll ` +
      `(x=${Math.round(hit.x)}, y=${Math.round(hit.y)}, ` +
      `right=${Math.round(hit.x + hit.width)}, bottom=${Math.round(hit.y + hit.height)}, ` +
      `safeBottom=${Math.round(hit.safeBottom)})\n`,
    );
    return { count: 0, labels: [] };
  }

  const boxLeft = allowTallClamp ? clampedLeft : Math.max(0, hit.x - 2);
  const boxTop = allowTallClamp ? clampedTop : Math.max(0, hit.y - 2);
  const boxRight = allowTallClamp ? clampedRight : Math.min(vw, hit.x + hit.width + 2);
  const boxBottom = allowTallClamp ? clampedBottom : Math.min(vh, hit.y + hit.height + 2);
  const full = { left: boxLeft, top: boxTop, width: boxRight - boxLeft, height: boxBottom - boxTop };

  const gap = 6;
  const shortHorizontal = stepKey === "open" ? 18 : 60;
  const horizontalH = 24;
  const verticalW = 24;
  const verticalH = 20;
  const canRight = vw - boxRight >= shortHorizontal + gap + 4;
  const canLeft = boxLeft >= shortHorizontal + gap + 4;
  const canBelow = hit.belowRoom >= verticalH + gap + 4;
  const canAbove = boxTop >= 32 + verticalH + gap + 4;
  const fallback: ArrowSide[] = ["right", "left", "below", "above"];
  const order = [preferred[stepKey], ...fallback.filter((s) => s !== preferred[stepKey])];
  let side: ArrowSide = preferred[stepKey];
  for (const candidate of order) {
    if (candidate === "right" && canRight) { side = candidate; break; }
    if (candidate === "left" && canLeft) { side = candidate; break; }
    if (candidate === "below" && canBelow) { side = candidate; break; }
    if (candidate === "above" && canAbove) { side = candidate; break; }
  }

  const aw = side === "left" || side === "right" ? shortHorizontal : verticalW;
  const ah = side === "left" || side === "right" ? horizontalH : verticalH;
  const centerX = (boxLeft + boxRight) / 2;
  const centerY = (boxTop + boxBottom) / 2;
  let ax = 0;
  let ay = 0;
  if (side === "right") {
    ax = boxRight + gap;
    ay = centerY - ah / 2;
  } else if (side === "left") {
    ax = boxLeft - gap - aw;
    ay = centerY - ah / 2;
  } else if (side === "above") {
    // Wide option tables have a full-width description line directly above
    // them. Put the pointer near the empty right edge instead of on top of
    // that sentence; it still points at the table it belongs to.
    const wide = boxRight - boxLeft >= 900;
    ax = wide ? boxRight - 80 - aw / 2 : centerX - aw / 2;
    ay = boxTop - gap - ah;
  } else {
    ax = centerX - aw / 2;
    ay = boxBottom + gap;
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

    const ac = "#e11d48";
    const open = '<svg xmlns="http://www.w3.org/2000/svg" class="guidebook-annotation-badge" style="position:fixed;overflow:visible;pointer-events:none;z-index:1000000;';
    const close = "</svg>";
    const aw = Math.round(a.w);
    const ah = Math.round(a.h);
    const cx = aw / 2;
    const cy = ah / 2;
    const neck = Math.max(8, Math.min(aw - 4, 16));
    let arrow = "";
    if (dir === "right") {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + (aw - 2) + '" y1="' + cy + '" x2="' + neck + '" y2="' + cy + '" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + (aw - 2) + '" y1="' + cy + '" x2="' + neck + '" y2="' + cy + '" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M2,' + cy + ' L' + neck + ',' + (cy - 7) + ' L' + neck + ',' + (cy + 7) + ' Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else if (dir === "left") {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="2" y1="' + cy + '" x2="' + neck + '" y2="' + cy + '" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="2" y1="' + cy + '" x2="' + neck + '" y2="' + cy + '" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M' + (aw - 2) + ',' + cy + ' L' + neck + ',' + (cy - 7) + ' L' + neck + ',' + (cy + 7) + ' Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else if (dir === "above") {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + cx + '" y1="2" x2="' + cx + '" y2="10" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + cx + '" y1="2" x2="' + cx + '" y2="10" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M' + cx + ',' + (ah - 2) + ' L' + (cx - 7) + ',10 L' + (cx + 7) + ',10 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + cx + '" y1="' + (ah - 2) + '" x2="' + cx + '" y2="10" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + cx + '" y1="' + (ah - 2) + '" x2="' + cx + '" y2="10" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M' + cx + ',2 L' + (cx - 7) + ',10 L' + (cx + 7) + ',10 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    }
    if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
  }, { b: full, a: { x: ax, y: ay, w: aw, h: ah }, dir: side });

  return { count: 1, labels: [label] };
}

/** Mask the admin account menu and the administration email field. No
 * setting is changed; masking is applied only to the screenshot. */
export async function captureSettingsScreenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
  const masks: Locator[] = [...(mask ?? [])];
  const account = page.locator("#wp-admin-bar-my-account");
  if (await account.count().catch(() => 0)) masks.push(account);

  // WordPress 7.1 uses #new_admin_email for the visible Administration Email
  // Address field; older versions and network screens may use #admin_email.
  // The shared PII mask covers input[type="email"], but direct section
  // previews do not receive that mask, so add both explicitly.
  for (const selector of [
    "#new_admin_email:visible",
    "#admin_email:visible",
    'input[type="email"]:visible',
    'input[type="password"]:visible',
  ]) {
    const locator = page.locator(selector);
    if (await locator.count().catch(() => 0)) masks.push(locator);
  }

  // Writing Settings can carry a real mailbox login and password for Post
  // via email. They are outside this chapter's target table, but masking the
  // values keeps a directly rendered figure from publishing a credential.
  for (const selector of ["#mailserver_login:visible", "#mailserver_pass:visible"]) {
    const locator = page.locator(selector);
    if (await locator.count().catch(() => 0)) masks.push(locator);
  }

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

/** Clear marks and page-level notice hiding. Nothing is reverted because no
 * setting, permalink, or privacy page was changed and no new health check was
 * requested. */
export async function restoreSettingsStep(page: Page, stepKey: string): Promise<void> {
  await clearSettingsTargets(page);
  await clearSettingsAnnotations(page);
  await restoreSettingsChrome(page);
  await parkSettingsMouse(page);
  if (stepKey === "site-health") {
    process.stdout.write("[section-8-settings:restore:site-health] reviewed status only; no new check or copy action\n");
  } else if (SETTINGS_STEPS.includes(stepKey as SettingsStepKey)) {
    process.stdout.write(`[section-8-settings:restore:${stepKey}] no setting saved\n`);
  }
}

export interface SettingsRenderArgs {
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

export function renderSettingsSection(args: SettingsRenderArgs): string {
  const { steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 19. Settings & Site Health\n\n`;
  md += `Settings are the site-wide switches: they affect every page, every visitor, and sometimes every link. Unlike a page or a post, a setting is not tied to one piece of content. A change here can alter the homepage, sign-in, search results, comments, or the files WordPress creates from an upload.\n\n`;
  md += `> **Review before you change.** The screens in this chapter are shown before any change. A setting is not saved until you click Save Changes. Some changes take effect across the whole site immediately after saving, so confirm the current value and the approved change first.\n\n`;
  md += `**The core screens at a glance.**\n\n`;
  md += `| Screen | What it controls |\n`;
  md += `| --- | --- |\n`;
  md += `| **General Settings** | Site title, tagline, site addresses, administration email, membership, language, time zone, and date formats |\n`;
  md += `| **Writing Settings** | Default category and format for new posts, and optional posting by email |\n`;
  md += `| **Reading Settings** | Homepage display, feed length, and search-engine visibility |\n`;
  md += `| **Discussion Settings** | Comment defaults, moderation, notifications, and avatars |\n`;
  md += `| **Media Settings** | Maximum image sizes WordPress generates for future uploads |\n`;
  md += `| **Permalink Settings** | The URL pattern for posts, pages, categories, and tags |\n`;
  md += `| **Privacy Settings** | Which page is the site's published Privacy Policy |\n`;
  md += `| **Site Health Status** | A diagnostic summary of WordPress, PHP, security, and performance checks |\n\n`;
  md += `**Who can change what.** Use this table before you edit a field. If a change is not listed in the middle column, ask Shinjiru first.\n\n`;
  md += `| Screen | You may change | Ask Shinjiru first |\n`;
  md += `| --- | --- | --- |\n`;
  md += `| **General Settings** | Site Title, Tagline, time zone, and date/time formats | WordPress Address, Site Address, Administration Email, and Membership |\n`;
  md += `| **Writing Settings** | Default category and default post format | The Post via email mailbox credentials |\n`;
  md += `| **Reading Settings** | Posts per page or feed length, if the owner agrees | The static homepage setting and search-engine visibility |\n`;
  md += `| **Discussion Settings** | The comment policy approved by the owner | Closing comments or changing moderation site-wide |\n`;
  md += `| **Media Settings** | Review the current sizes | Changing image sizes or regenerating thumbnails |\n`;
  md += `| **Permalink Settings** | Review the current structure and warnings | Any change to the URL structure or rewrite rules |\n`;
  md += `| **Privacy Settings** | Review the selected Privacy Policy page | Creating or publishing a policy page |\n`;
  md += `| **Site Health Status** | Read the Status results | Running checks, installing fixes, or copying site information |\n\n`;
  md += `**Users are separate.** Add or change Editors, Authors, Contributors, and Subscribers in Chapter 18. Only Shinjiru should change an Administrator role, delete an account, or reset another person's password.\n\n`;
  md += `**Before you change a setting.** Confirm what the setting affects and who approved the change. Change one setting at a time, note the old value, and take a screenshot if the value is hard to restore. Do not test a change on the live site during business hours. If the setting mentions URLs, permalinks, PHP, server software, or rewrite rules, ask the developer or host first.\n\n`;

  const hasOtherSettingsShots = steps.some(
    (s) => s.step.id !== "settings-site-health" && Boolean(s.screenshotUrl),
  );
  let num = 1;
  for (let i = 0; i < SETTINGS_STEP_META.length; i++) {
    const meta = SETTINGS_STEP_META[i];
    const step = byId.get(`settings-${meta.key}`);
    if (
      meta.key === "site-health" &&
      (step?.notApplicable ||
        step?.step.labels?.includes("__SKIP_NO_SITE_HEALTH__") ||
        ((!step || !step.screenshotUrl) && hasOtherSettingsShots))
    ) {
      continue;
    }
    md += `### 19.${num} ${meta.heading}\n`;
    md += `${step?.step.instruction || meta.instruction}\n\n`;
    md += `${renderScreenshot(step, meta.title, `19.${num}`) || missingNote}\n`;
    num++;
  }

  md += `**The settings red list.** Do not change the **WordPress Address** or **Site Address** without the developer; either can lock you out of the admin or break every link. Do not change the **Permalink Structure** to "make URLs prettier" unless redirects are planned. Do not change the **Administration Email Address** to an inbox you cannot open. Do not enable **Anyone can register** unless the site owner has a plan for accounts, roles, and spam. Do not turn on **Discourage search engines** on a live site, or turn it off without telling the owner. Do not loosen comment moderation or publish a privacy policy just to clear a notice. Do not press **Create Draft Page** or publish a policy page without the owner's approved wording. Do not change the PHP version, install a plugin, or remove a theme because Site Health recommended it; those are separate maintenance decisions.\n\n`;
  md += `**Permalinks and warnings.** The Permalink Settings screen may show a warning about **.htaccess**, rewrite rules, or a structure that WordPress could not update. Do not ignore it: a broken rewrite rule can make every page except the homepage return "404 Not Found". Keep the current structure, copy the exact warning for the developer or Shinjiru Technology support, and do not press Save Changes to see whether the warning clears. Keep warning and error notices visible; hide only routine success messages if they obscure the fields.\n\n`;
  md += `**Site Health without the noise.** The **Status** tab groups results into critical issues, recommended improvements, and passed tests. Read the critical issues first, then the recommended items, and decide with the developer whether an item is safe to act on. A recommendation is not an instruction: a missing module, an inactive theme, or an older PHP version may be intentional for this site. The **Info** tab can contain server paths, database details, and account information. This chapter stays on the **Status** tab and does not open the **Info** tab. Do not press **Copy site info** and paste that report into a public document; share it only through the agreed private support channel.\n\n`;
  md += `**Do's and don'ts.**\n\n`;
  md += `- Do review one screen at a time and write down what changed.\n`;
  md += `- Do keep the current permalink structure until redirects are ready.\n`;
  md += `- Do use a mailbox you can open for the Administration Email Address.\n`;
  md += `- Do leave membership off unless accounts are part of the site's purpose.\n`;
  md += `- Do treat Site Health warnings as questions for the developer, not orders.\n`;
  md += `- Don't press Save Changes just to see what a screen does.\n`;
  md += `- Don't change a URL, permalink, or PHP setting during a content update.\n`;
  md += `- Don't publish a privacy policy without the owner's approved wording.\n`;
  md += `- Don't copy Site Health Info into a public chat or document.\n\n`;
  md += `**If something looks wrong.** If the site title or tagline is wrong, correct it in General Settings and check the live header after saving. If the homepage shows the wrong page, check Reading Settings and confirm the selected page is published. If a comment is missing, check Discussion Settings and the comment's moderation status before changing the site-wide policy. If an image is blurry or cropped, check Media Settings and the image's own dimensions before changing the global sizes. If links return 404 after a permalink change, stop editing and ask the host to restore the previous structure and rewrite rules. If sign-in breaks after an address change, use the host's recovery path; do not create a second administrator account.\n\n`;
  md += `**Settings are not content.** Change page text and images in Pages or the Media Library, menu labels in Appearance → Menus, and user access in Users. Use Settings only for site-wide behavior. A plugin or host may add its own settings page under Settings or under a separate menu; those pages follow the plugin's or host's instructions, not this chapter.\n\n`;
  md += `**After a change.** Press Save Changes once, wait for the confirmation, and open the live site in a private window. Check the homepage, one inner page, the menu, and the sign-in screen. If the site uses a cache, purge it once and recheck. Write down the setting, the old value, the new value, and the date. If the change affects URLs, keep the old links working with redirects before announcing the new ones. If you cannot sign in or the site returns a server error, contact Shinjiru Technology support instead of changing more settings.\n\n`;
  return md;
}

export const settingsSection: SectionModule = {
  id: "section-8-settings",
  title: "Settings & Site Health",
  guideTitle: "19. Settings & Site Health",
  tocLine: `- [19. Settings & Site Health](#19-settings--site-health)`,
  takes: [{ key: "steps", slot: "settings", match: (s) => isSettingsStep(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderSettingsSection({
      steps: taken.steps || [],
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildSettingsSteps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isSettingsStep(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isSettingsStep(s.step));
  },
};
