import { browserHeadless } from "../scans/config";
import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";
import { publicSiteOrigin } from "./types";
import { waitForIconFonts, waitForPublicPageStable } from "./page-ready";
import { cleanAdminPageForScreenshot } from "../scans/visual-annotator";

/**
 * Scan browser guards abort `resourceType === "media"` at context level, so
 * hero background videos (e.g. the homepage turbofan mp4) render as a grey
 * void on the scan path. A page-level route takes precedence over the
 * context guard, so Figure 3.2 opts video back in just for this step; the
 * capture removes the route again so later steps keep the fast blocking
 * behavior.
 */
const VIDEO_ALLOW_PATTERN = "**/*.{mp4,webm,ogv,m4v}";

export async function allowHeroVideo(page: Page): Promise<void> {
  await page.route(VIDEO_ALLOW_PATTERN, (route) => route.continue()).catch(() => undefined);
}

async function restoreVideoGuard(page: Page): Promise<void> {
  await page.unroute(VIDEO_ALLOW_PATTERN).catch(() => undefined);
}

export const ENTRY_METHOD_A_TITLE = "WordPress Admin Bar — Site Name & Visit Site Shortcut";
export const ENTRY_METHOD_A_LABELS = ["Site Name", "Visit Site Shortcut"];
export const ARRIVAL_ELEMENTOR_TITLE = "Live Public Website — Edit with Elementor Button";
export const ARRIVAL_ELEMENTOR_LABELS = ["Edit with Elementor"];
export const ENTRY_METHOD_B_TITLE = "All Pages — Edit with Elementor Row Shortcut";
export const ENTRY_METHOD_B_LABELS = ["Edit with Elementor"];
export const PAGES_DIRECTORY_TITLE = "All Pages Directory — Add Page";

/** 3.1 figure identity: the Pages directory and its Add Page button. */
export function isPagesDirectoryStep(step: PlanStep): boolean {
  if (step.id === "section-pages-directory") return true;
  const h = `${step.id} ${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")}`;
  if (/elementor|wp-login|login|dashboard|visit site|live public website/i.test(h)) return false;
  return /all pages directory|pages directory.*add (new )?page|add (new )?page/i.test(h);
}

export function buildPagesDirectoryStep(stepIndex: number): PlanStep {
  return {
    id: "section-pages-directory",
    stepNumber: stepIndex,
    sectionTitle: "3. Pages & Content",
    title: PAGES_DIRECTORY_TITLE,
    instruction:
      "In the left sidebar, open Pages → All Pages [Pages Directory]. Review the list of pages, then click Add Page [Add Page] (labeled Add New Page on some WordPress versions) when you need to create a page.",
    urlPath: "edit.php?post_type=page",
    action: "navigate",
    targetSelector: "a.page-title-action",
    highlightSelectors: ["a.page-title-action"],
    labels: ["Add Page"],
    figureCaption: `Figure ${stepIndex} — All Pages Directory with Add Page`,
    calloutNote:
      "The list shows every page and its status. Use Add Page to start a new one; use a row's Edit with Elementor link to change an existing one.",
    preferPlanHighlights: true,
  };
}

/** 3.2 figure identity: the Pages-row Elementor link, nothing else. */
export function isEntryMethodB(step: PlanStep): boolean {
  const h = `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
  if (/wp-login|login portal|dashboard|visit site|view site|live public website|widget|navigator|inspector|responsive|theme builder/i.test(h)) return false;
  return /edit with elementor row|row.*elementor|all pages.*elementor|pages.*row shortcut/i.test(h);
}

export function buildEntryMethodBStep(stepIndex: number): PlanStep {
  return {
    id: "section-entry-method-b",
    stepNumber: stepIndex,
    sectionTitle: "3. Pages & Content",
    title: ENTRY_METHOD_B_TITLE,
    instruction:
      "In Pages → All Pages [Pages Directory], hover any page row [Page Row] and click its Edit with Elementor link [Edit with Elementor] to open that page in the visual editor.",
    urlPath: "edit.php?post_type=page",
    action: "hover",
    targetSelector: "#the-list tr .row-title",
    highlightSelectors: ["#the-list tr a.elementor-edit-link", "#the-list"],
    labels: [...ENTRY_METHOD_B_LABELS],
    figureCaption: `Figure ${stepIndex} — Pages Directory with Edit with Elementor Row Link`,
    calloutNote: "Hovering a page row reveals its quick links including Edit with Elementor.",
  };
}

/** 3.1 figure identity: the Visit Site hover step, nothing else. */
export function isEntryMethodA(step: PlanStep): boolean {
  const h = `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
  if (/elementor|wp-login|login/i.test(h)) return false;
  return /wp-admin-bar-site-name|wp-admin-bar-view-site|visit site|site name.*admin bar|admin bar.*site name/i.test(h);
}

/** 3.2 figure identity: the live-site Edit with Elementor button, nothing else. */
export function isArrivalElementor(step: PlanStep): boolean {
  const h = `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
  if (/wp-login|login portal|dashboard|visit site|view site|action shortcut|widget|navigator|inspector|responsive|theme builder/i.test(h)) return false;
  return /edit with elementor button/i.test(h);
}

/**
 * Live-button fallback: the section-3 button step plus planner topbar
 * variants ("Action Shortcut") carrying the same logged-in toolbar shot.
 */
export function isLiveButtonStep(step: PlanStep): boolean {
  if (isArrivalElementor(step)) return true;
  const h = `${step.title} ${(step.labels || []).join(" ")} ${step.targetSelector || ""}`;
  return /wp-admin-bar-elementor|elementor_edit|edit with elementor.*(action shortcut|link)|live public website.*elementor.*shortcut/i.test(h);
}

/**
 * Pages-row fallback: the section-3 row link plus the generic All Pages
 * directory step used by broader plan scopes.
 */
export function isPagesRowStep(step: PlanStep): boolean {
  if (isEntryMethodB(step)) return true;
  return /all pages|pages directory/i.test(step.title) && /edit\.php\?post_type=page/.test(step.urlPath);
}

export function buildArrivalElementorStep(stepIndex: number, siteUrl: string): PlanStep {
  return {
    id: "section-arrival-elementor",
    stepNumber: stepIndex,
    sectionTitle: "3. Pages & Content",
    title: ARRIVAL_ELEMENTOR_TITLE,
    instruction:
      "On your live public website [Live Homepage], click the Edit with Elementor button [Edit with Elementor] in the top admin toolbar to open this exact page in the visual editor.",
    urlPath: publicSiteOrigin(siteUrl),
    action: "hover",
    targetSelector: "[id^=\"wp-admin-bar-elementor_edit\"]",
    highlightSelectors: ["[id^=\"wp-admin-bar-elementor_edit\"]", "#wp-admin-bar-elementor_edit"],
    labels: [...ARRIVAL_ELEMENTOR_LABELS],
    figureCaption: `Figure ${stepIndex} — Live Public Website with Edit with Elementor Shortcut`,
    calloutNote: "The live homepage proves the visitor view; the toolbar button jumps straight into editing.",
  };
}

export interface EntryMethodAAnnotationResult {
  count: number;
  labels: string[];
}

/**
 * Section 3 owns 3.1 end-to-end: hovers the site name to reveal the Visit
 * Site submenu, boxes the site name (1) and the revealed Visit Site link
 * (2) with fixed corner badges. No searching, so badge 2 can never drift to
 * "+ New" or down the page. Generic run-scan / visual-annotator is bypassed.
 */
export async function annotateEntryMethodA(page: Page): Promise<EntryMethodAAnnotationResult> {
  await page
    .hover("#wp-admin-bar-site-name > a, #wp-admin-bar-site-name")
    .catch(() => {
      process.stdout.write("[section-3-entry:annotate:visit-site] hover failed, forcing submenu open\n");
    });
  await page.waitForTimeout(350).catch(() => undefined);

  return page.evaluate(() => {
    // NOTE: flat loops only — nested named functions get __name-wrapped and
    // throw in the browser.
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();

    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Force the Visit Site submenu open (headless hover can be flaky).
    const siteName = document.querySelector("#wp-admin-bar-site-name") as HTMLElement | null;
    if (siteName) {
      const subs = siteName.querySelectorAll(".ab-sub-wrapper, .ab-submenu, ul");
      for (let i = 0; i < subs.length; i++) {
        const sub = subs[i] as HTMLElement;
        sub.style.display = "block";
        sub.style.visibility = "visible";
        sub.style.opacity = "1";
      }
    }

    let nameBox = { left: 0, top: 0, width: 120, height: 32, right: 120, bottom: 32 };
    if (siteName) {
      const r = siteName.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        nameBox = { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
      }
    }
    // First visible link inside the revealed dropdown = Visit Site.
    let visitBox = { left: 0, top: 32, width: 140, height: 28, right: 140, bottom: 60 };
    if (siteName) {
      const links = siteName.querySelectorAll("a");
      for (let i = 0; i < links.length; i++) {
        const a = links[i] as HTMLElement;
        if (a === siteName.querySelector("a")) continue;
        const style = window.getComputedStyle(a);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const r = a.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) continue;
        visitBox = { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
        break;
      }
    }

    const boxes = [nameBox, visitBox];
    const badgeLabels = ["Site Name", "Visit Site Shortcut"];
    const labels: string[] = [];
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const box = document.createElement("div");
      box.className = "guidebook-annotation-box";
      box.style.position = "fixed";
      box.style.top = `${Math.round(b.top - 2)}px`;
      box.style.left = `${Math.round(b.left - 2)}px`;
      box.style.width = `${Math.round(b.width + 4)}px`;
      box.style.height = `${Math.round(b.height + 4)}px`;
      box.style.border = "2.5px solid #e11d48";
      box.style.borderRadius = "6px";
      box.style.backgroundColor = "rgba(225, 29, 72, 0.08)";
      box.style.boxShadow = "0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25)";
      box.style.pointerEvents = "none";
      box.style.zIndex = "999999";
      document.body.appendChild(box);

      // Straight pointer arrow, no numbered badge: red shaft with white
      // casing and arrowhead, glued to the first box side with room.
      {
        const ac = "#e11d48";
        const cy = Math.round((b.top + b.bottom) / 2);
        const cx = Math.round((b.left + b.right) / 2);
        const open = '<svg xmlns="http://www.w3.org/2000/svg" class="guidebook-annotation-badge" style="position:fixed;overflow:visible;pointer-events:none;z-index:1000000;';
        const close = "</svg>";
        let arrow = "";
        if (b.right + 104 <= vw - 4) {
          const ax = Math.round(b.right - 2);
          const ay = Math.max(4, Math.min(cy - 14, vh - 32));
          arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:100px;height:28px;">'
            + '<line x1="98" y1="14" x2="22" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
            + '<line x1="98" y1="14" x2="22" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
            + '<path d="M4,14 L22,5 L22,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
        } else if (b.left - 104 >= 4) {
          const ax = Math.round(b.left - 98);
          const ay = Math.max(4, Math.min(cy - 14, vh - 32));
          arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:100px;height:28px;">'
            + '<line x1="2" y1="14" x2="78" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
            + '<line x1="2" y1="14" x2="78" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
            + '<path d="M96,14 L78,5 L78,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
        } else if (b.bottom + 104 <= vh - 4) {
          const ax = Math.max(4, Math.min(cx - 14, vw - 32));
          const ay = Math.round(b.bottom - 2);
          arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:28px;height:100px;">'
            + '<line x1="14" y1="98" x2="14" y2="22" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
            + '<line x1="14" y1="98" x2="14" y2="22" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
            + '<path d="M14,4 L5,22 L23,22 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
        } else if (b.top - 104 >= 4) {
          const ax = Math.max(4, Math.min(cx - 14, vw - 32));
          const ay = Math.round(b.top - 98);
          arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:28px;height:100px;">'
            + '<line x1="14" y1="2" x2="14" y2="78" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
            + '<line x1="14" y1="2" x2="14" y2="78" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
            + '<path d="M14,96 L5,78 L23,78 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
        }
        if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
      }
      labels.push(badgeLabels[i]);
    }
    return { count: labels.length, labels };
  });
}

export interface ArrivalElementorAnnotationResult {
  count: number;
  labels: string[];
}

/**
 * Section 3 owns 3.2 end-to-end: boxes the Edit with Elementor button in the
 * live-site toolbar with a fixed corner badge. Single highlight — the button
 * is the only thing the user must click.
 */
export async function annotateArrivalElementor(page: Page): Promise<ArrivalElementorAnnotationResult> {
  // If the public site is behind Hide My Site or Password Protected, unlock it first
  const gateInput = page.locator("input[name='hwsp_motech'], input[name='password_protected_pwd']").first();
  if (await gateInput.isVisible({ timeout: 1500 }).catch(() => false)) {
    process.stdout.write("[section-3-entry:arrival-elementor] Hide My Site frontend gate detected; unlocking with tms6\n");
    await gateInput.fill("tms6");
    await Promise.all([
      page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => undefined),
      page.locator("button[type='submit'], input[type='submit']").first().click().catch(() => undefined),
    ]);
    await page.waitForTimeout(1000);
  }

  // Public homepage is image-heavy: settlePage() only waits domcontentloaded +
  // 150ms here, so gate on real paint (lazy images, Elementor waypoints,
  // decoded hero, hero video frames, icon fonts) before annotating. Covers
  // both the scan and the capture-section entry CLI. Bounded + never throws.
  await allowHeroVideo(page);
  await waitForPublicPageStable(page, "section-3-entry:arrival-stable");
  // Park the cursor over neutral content: the previous step's hover position
  // persists across navigation and would otherwise leave a toolbar dropdown
  // open in the shot.
  try {
    const vp = page.viewportSize() || { width: 1440, height: 1000 };
    await page.mouse.move(Math.round(vp.width / 2), 400);
    await page.waitForTimeout(250);
  } catch {
    // non-fatal
  }
  return page.evaluate(() => {
    // NOTE: flat loops only — nested named functions get __name-wrapped and
    // throw in the browser.
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // Close any toolbar dropdown left open by cursor position.
    const openSubs = document.querySelectorAll("#wpadminbar .ab-sub-wrapper, #wpadminbar .ab-submenu");
    for (let i = 0; i < openSubs.length; i++) {
      (openSubs[i] as HTMLElement).style.display = "none";
    }
    const sels = ["[id^=\"wp-admin-bar-elementor_edit\"]", "#wp-admin-bar-elementor_edit", "#wpadminbar"];
    let btn: HTMLElement | null = null;
    for (let s = 0; s < sels.length && !btn; s++) {
      const els = document.querySelectorAll(sels[s]);
      for (let e = 0; e < els.length && !btn; e++) {
        const h = els[e] as HTMLElement;
        if (sels[s] === "#wpadminbar") {
          const link = h.querySelector("[id^=\"wp-admin-bar-elementor_edit\"]") as HTMLElement | null;
          if (link) {
            const r = link.getBoundingClientRect();
            if (r.width > 10 && r.height > 10) btn = link;
          }
          continue;
        }
        const style = window.getComputedStyle(h);
        if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
        const r = h.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) continue;
        btn = h;
      }
    }
    const b = btn
      ? btn.getBoundingClientRect()
      : { left: vw - 220, top: 2, width: 180, height: 28, right: vw - 40, bottom: 30 };

    const box = document.createElement("div");
    box.className = "guidebook-annotation-box";
    box.style.position = "fixed";
    box.style.top = `${Math.round(b.top - 2)}px`;
    box.style.left = `${Math.round(b.left - 2)}px`;
    box.style.width = `${Math.round(b.width + 4)}px`;
    box.style.height = `${Math.round(b.height + 4)}px`;
    box.style.border = "2.5px solid #e11d48";
    box.style.borderRadius = "6px";
    box.style.backgroundColor = "rgba(225, 29, 72, 0.08)";
    box.style.boxShadow = "0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25)";
    box.style.pointerEvents = "none";
    box.style.zIndex = "999999";
    document.body.appendChild(box);

    // Straight pointer arrow, no numbered badge: red shaft with white
    // casing and arrowhead, glued to the first box side with room.
    {
      const ac = "#e11d48";
      const cy = Math.round((b.top + b.bottom) / 2);
      const cx = Math.round((b.left + b.right) / 2);
      const open = '<svg xmlns="http://www.w3.org/2000/svg" class="guidebook-annotation-badge" style="position:fixed;overflow:visible;pointer-events:none;z-index:1000000;';
      const close = "</svg>";
      let arrow = "";
      if (b.right + 104 <= vw - 4) {
        const ax = Math.round(b.right - 2);
        const ay = Math.max(4, Math.min(cy - 14, vh - 32));
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:100px;height:28px;">'
          + '<line x1="98" y1="14" x2="22" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="98" y1="14" x2="22" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M4,14 L22,5 L22,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
      } else if (b.left - 104 >= 4) {
        const ax = Math.round(b.left - 98);
        const ay = Math.max(4, Math.min(cy - 14, vh - 32));
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:100px;height:28px;">'
          + '<line x1="2" y1="14" x2="78" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="2" y1="14" x2="78" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M96,14 L78,5 L78,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
      } else if (b.bottom + 104 <= vh - 4) {
        const ax = Math.max(4, Math.min(cx - 14, vw - 32));
        const ay = Math.round(b.bottom - 2);
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:28px;height:100px;">'
          + '<line x1="14" y1="98" x2="14" y2="22" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="14" y1="98" x2="14" y2="22" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M14,4 L5,22 L23,22 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
      } else if (b.top - 104 >= 4) {
        const ax = Math.max(4, Math.min(cx - 14, vw - 32));
        const ay = Math.round(b.top - 98);
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:28px;height:100px;">'
          + '<line x1="14" y1="2" x2="14" y2="78" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="14" y1="2" x2="14" y2="78" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M14,96 L5,78 L23,78 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
      }
      if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
    }
    return { count: 1, labels: ["Edit with Elementor"] };
  });
}

/**
 * Section 3 owns its 3.2 capture: viewport PNG with PII masking + retry.
 */
export async function captureArrivalElementorScreenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
  try {
    try {
      return await page.screenshot({
        type: "png",
        fullPage: false,
        animations: "disabled",
        ...(mask && mask.length > 0 ? { mask, maskColor: "#64748b" } : {}),
        timeout: 12000,
      });
    } catch {
      // Drain delay: screenshot IPC timeouts happen when the renderer is
      // pegged (concurrent video download on a thin pipe). Give it 5s to
      // drain before the retry; costs nothing on the happy path.
      await page.waitForTimeout(5000).catch(() => undefined);
      try {
        return await page.screenshot({ type: "png", fullPage: false, animations: "disabled", timeout: 10000 });
      } catch {
        return null;
      }
    }
  } finally {
    // Re-arm the context media guard for later steps sharing this page.
    await restoreVideoGuard(page);
  }
}
export async function captureEntryMethodAScreenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
  try {
    return await page.screenshot({
      type: "png",
      fullPage: false,
      animations: "disabled",
      ...(mask && mask.length > 0 ? { mask, maskColor: "#64748b" } : {}),
      timeout: 12000,
    });
  } catch {
    // Drain delay: screenshot IPC timeouts happen when the renderer is
    // pegged (concurrent video download on a thin pipe). Give it 5s to
    // drain before the retry; costs nothing on the happy path.
    await page.waitForTimeout(5000).catch(() => undefined);
    try {
      return await page.screenshot({ type: "png", fullPage: false, animations: "disabled", timeout: 10000 });
    } catch {
      return null;
    }
  }
}

export interface EntryMethodBAnnotationResult {
  count: number;
  labels: string[];
}

/**
 * Wait until the Pages list table is fully rendered: at least one data row
 * present, row count stable across checks, no visible spinners. Logs and
 * proceeds on timeout — never fails the step, the visual review judges.
 */
export async function waitForPagesListStable(page: Page): Promise<void> {
  const tag = "section-3-entry:pages-stable";
  try {
    await page.waitForFunction(
      () => document.querySelectorAll("#the-list tr:not(.no-items)").length > 0,
      { timeout: 15000 },
    ).catch(() => {
      process.stdout.write(`[${tag}] no table rows in 15s, proceeding\n`);
    });
    let last = -1;
    for (let i = 0; i < 6; i++) {
      const count = await page.evaluate(() => {
        const spinning = document.querySelectorAll(".spinner.is-active, .ajax-loading, .loading");
        for (let s = 0; s < spinning.length; s++) {
          const el = spinning[s] as HTMLElement;
          const style = window.getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          return -1;
        }
        return document.querySelectorAll("#the-list tr:not(.no-items)").length;
      }).catch(() => -2);
      if (count > 0 && count === last) break;
      last = count;
      await page.waitForTimeout(500).catch(() => undefined);
    }
    if (last <= 0) {
      process.stdout.write(`[${tag}] table never settled, proceeding\n`);
    }
    // Fonts + images above/inside the table shift rows when they resolve
    // (font swap changes row heights). Settle them so annotate coordinates
    // still match the rows at capture time.
    await waitForIconFonts(page);
    await page.waitForFunction(() => {
      const imgs = document.querySelectorAll("img");
      for (let i = 0; i < imgs.length; i++) {
        const img = imgs[i] as HTMLImageElement;
        if (!img.currentSrc && !img.src) continue;
        if (!img.complete) return false;
      }
      return true;
    }, undefined, { timeout: 5000 }).catch(() => {
      process.stdout.write(`[${tag}] images not settled in 5s, proceeding\n`);
    });
    await page.waitForTimeout(800).catch(() => undefined);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    process.stdout.write(`[${tag}] failed (${detail}), proceeding\n`);
  }
}

/**
 * Section 3 owns 3.2 end-to-end: hovers a representative page row (Home when
 * present, otherwise the first row with an Elementor link) to reveal its
 * quick links, then boxes the Edit with Elementor row link with a fixed
 * corner badge. No searching, so the badge can never drift.
 */
export async function annotateEntryMethodB(page: Page): Promise<EntryMethodBAnnotationResult> {
  await cleanAdminPageForScreenshot(page, "#the-list");
  await waitForPagesListStable(page);
  const preferredRowIndex = await page
    .evaluate(() => {
      const rows = document.querySelectorAll("#the-list tr");
      let fallback = -1;
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i] as HTMLElement;
        if (!row.querySelector('a[href*="action=elementor"]')) continue;
        if (fallback < 0) fallback = i;
        const title = (row.querySelector(".row-title")?.textContent || "").trim();
        if (/^Home\b/i.test(title)) return i;
      }
      return fallback;
    })
    .catch(() => -1);
  const rowSelector =
    preferredRowIndex >= 0
      ? `#the-list tr:nth-child(${preferredRowIndex + 1})`
      : "#the-list tr:first-child";
  // Boxes are position:fixed snapshots: if the table shifts after drawing
  // (late fonts/images), the box lands on empty space — the exact Figure 3.3
  // failure. So draw, verify the link didn't move, retry on shift, and
  // exclude when it never stabilizes. Bounded: 3 attempts, fail closed.
  for (let attempt = 0; attempt < 3; attempt++) {
    await page
      .hover(`${rowSelector} .row-title`)
      .catch(() => {
        process.stdout.write("[section-3-entry:annotate:pages-row] hover failed, forcing row actions open\n");
      });
    await page.waitForTimeout(450).catch(() => undefined);

    const drawn = await page.evaluate((rowIndex) => {
    // NOTE: flat loops only - nested named functions get __name-wrapped and
    // throw in the browser.
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // Force row quick-links visible (headless hover can be flaky).
    const rows = document.querySelectorAll("#the-list tr");
    for (let i = 0; i < rows.length; i++) {
      const actions = (rows[i] as HTMLElement).querySelectorAll(".row-actions");
      for (let j = 0; j < actions.length; j++) {
        const a = actions[j] as HTMLElement;
        a.style.visibility = "visible";
        a.style.opacity = "1";
      }
    }
    // The Elementor row link: href carries action=elementor. Prefer the
    // representative row chosen before drawing; fall back to any row.
    let link: HTMLElement | null = null;
    for (let pass = 0; pass < 2 && !link; pass++) {
      const candidates =
        pass === 0 && rowIndex >= 0 && rows[rowIndex]
          ? (rows[rowIndex] as HTMLElement).querySelectorAll("a")
          : document.querySelectorAll("#the-list a");
      for (let i = 0; i < candidates.length && !link; i++) {
        const a = candidates[i] as HTMLAnchorElement;
        const href = a.getAttribute("href") || "";
        if (href.indexOf("action=elementor") === -1) continue;
        const style = window.getComputedStyle(a);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const r = a.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) continue;
        link = a;
      }
    }
    if (!link) return { count: 0, labels: [] as string[], rect: null };
    const b = link.getBoundingClientRect();

    const box = document.createElement("div");
    box.className = "guidebook-annotation-box";
    box.style.position = "fixed";
    box.style.top = `${Math.round(b.top - 2)}px`;
    box.style.left = `${Math.round(b.left - 2)}px`;
    box.style.width = `${Math.round(b.width + 4)}px`;
    box.style.height = `${Math.round(b.height + 4)}px`;
    box.style.border = "2.5px solid #e11d48";
    box.style.borderRadius = "6px";
    box.style.backgroundColor = "rgba(225, 29, 72, 0.08)";
    box.style.boxShadow = "0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25)";
    box.style.pointerEvents = "none";
    box.style.zIndex = "999999";
    document.body.appendChild(box);

    // Straight pointer arrow, no numbered badge: red shaft with white
    // casing and arrowhead, glued to the first box side with room.
    {
      const ac = "#e11d48";
      const cy = Math.round((b.top + b.bottom) / 2);
      const cx = Math.round((b.left + b.right) / 2);
      const open = '<svg xmlns="http://www.w3.org/2000/svg" class="guidebook-annotation-badge" style="position:fixed;overflow:visible;pointer-events:none;z-index:1000000;';
      const close = "</svg>";
      let arrow = "";
      if (b.right + 104 <= vw - 4) {
        const ax = Math.round(b.right - 2);
        const ay = Math.max(4, Math.min(cy - 14, vh - 32));
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:100px;height:28px;">'
          + '<line x1="98" y1="14" x2="22" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="98" y1="14" x2="22" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M4,14 L22,5 L22,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
      } else if (b.left - 104 >= 4) {
        const ax = Math.round(b.left - 98);
        const ay = Math.max(4, Math.min(cy - 14, vh - 32));
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:100px;height:28px;">'
          + '<line x1="2" y1="14" x2="78" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="2" y1="14" x2="78" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M96,14 L78,5 L78,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
      } else if (b.bottom + 104 <= vh - 4) {
        const ax = Math.max(4, Math.min(cx - 14, vw - 32));
        const ay = Math.round(b.bottom - 2);
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:28px;height:100px;">'
          + '<line x1="14" y1="98" x2="14" y2="22" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="14" y1="98" x2="14" y2="22" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M14,4 L5,22 L23,22 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
      } else if (b.top - 104 >= 4) {
        const ax = Math.max(4, Math.min(cx - 14, vw - 32));
        const ay = Math.round(b.top - 98);
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:28px;height:100px;">'
          + '<line x1="14" y1="2" x2="14" y2="78" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="14" y1="2" x2="14" y2="78" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M14,96 L5,78 L23,78 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
      }
      if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
    }
    return { count: 1, labels: ["Edit with Elementor"], rect: { top: b.top, left: b.left, width: b.width, height: b.height } };
    }, preferredRowIndex);
    if (!drawn.rect) continue;
    await page.waitForTimeout(700).catch(() => undefined);
    const now = await page.evaluate((rowIndex) => {
      const rows = document.querySelectorAll("#the-list tr");
      const fresh =
        rowIndex >= 0 && rows[rowIndex]
          ? (rows[rowIndex] as HTMLElement).querySelectorAll("a")
          : document.querySelectorAll("#the-list a");
      for (let i = 0; i < fresh.length; i++) {
        const a = fresh[i] as HTMLAnchorElement;
        const href = a.getAttribute("href") || "";
        if (href.indexOf("action=elementor") === -1) continue;
        const style = window.getComputedStyle(a);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const r = a.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) continue;
        return { top: r.top, left: r.left };
      }
      return null;
    }, preferredRowIndex).catch(() => null);
    if (now && Math.abs(now.top - drawn.rect.top) < 3 && Math.abs(now.left - drawn.rect.left) < 3) {
      // Stable: re-hover so the quick links show at capture, then hand over.
      await page.hover(`${rowSelector} .row-title`).catch(() => undefined);
      return { count: drawn.count, labels: drawn.labels };
    }
    await page.evaluate(() => {
      const cleared = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
      for (let i = 0; i < cleared.length; i++) cleared[i].remove();
    }).catch(() => undefined);
  }
  await page.evaluate(() => {
    const cleared = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < cleared.length; i++) cleared[i].remove();
  }).catch(() => undefined);
  process.stdout.write("[section-3-entry:annotate:pages-row] link never stabilized, excluding\n");
  return { count: 0, labels: [] };
}

/**
 * Section 3 owns its 3.2 capture: viewport PNG with PII masking + retry.
 */
export async function captureEntryMethodBScreenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
  try {
    return await page.screenshot({
      type: "png",
      fullPage: false,
      animations: "disabled",
      ...(mask && mask.length > 0 ? { mask, maskColor: "#64748b" } : {}),
      timeout: 12000,
    });
  } catch {
    // Drain delay: screenshot IPC timeouts happen when the renderer is
    // pegged (concurrent video download on a thin pipe). Give it 5s to
    // drain before the retry; costs nothing on the happy path.
    await page.waitForTimeout(5000).catch(() => undefined);
    try {
      return await page.screenshot({ type: "png", fullPage: false, animations: "disabled", timeout: 10000 });
    } catch {
      return null;
    }
  }
}

export const section3: SectionModule = {
  id: "section-3",
  title: "Pages & Content",
  guideTitle: "3. Pages & Content",
  tocLine: [
    `- [3. Pages & Content](#3-pages--content)`,
    `- [3.1 The Pages Directory](#31-the-pages-directory)`,
    `- [3.2 Edit an Existing Page in Elementor](#32-edit-an-existing-page-in-elementor)`,
    `- [3.3 Edit from the Live Site](#33-edit-from-the-live-site)`,
  ].join("\n"),
  takes: [
    { key: "pages", slot: "pages-directory", match: (s) => isPagesDirectoryStep(s.step) },
    { key: "backend", slot: "edit-row", match: (s) => isEntryMethodB(s.step) },
    { key: "live", slot: "live-button", match: (s) => isArrivalElementor(s.step) },
  ],
  renderGuide: (ctx, taken) => {
    let md = renderPagesDirectory({
      stepPages: taken.pages[0],
      publishChapter: ctx.chapterByKey?.publish,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    });
    md += renderEntryMethodB({
      stepEntryMethodB: taken.backend[0],
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    });
    md += renderArrivalElementor({
      stepArrivalElementor: taken.live[0],
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    });
    return md;
  },
  buildSteps(ctx: SiteDiscoveryContext, startIndex: number) {
    const pages = buildPagesDirectoryStep(startIndex);
    const backend = buildEntryMethodBStep(startIndex + 1);
    const live = buildArrivalElementorStep(startIndex + 2, ctx.siteUrl);
    return { steps: [pages, backend, live], nextIndex: startIndex + 3 };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isPagesDirectoryStep(step) || isEntryMethodB(step) || isArrivalElementor(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find(
      (s) =>
        !usedIds.has(s.step.id) &&
        (isPagesDirectoryStep(s.step) || isEntryMethodB(s.step) || isArrivalElementor(s.step)),
    );
  },
};

export function findEntryMethodBExecutedStep(
  steps: ExecutedStep[],
  usedIds: Set<string>,
): ExecutedStep | undefined {
  return steps.find((s) => !usedIds.has(s.step.id) && isEntryMethodB(s.step));
}

export function findArrivalElementorExecutedStep(
  steps: ExecutedStep[],
  usedIds: Set<string>,
): ExecutedStep | undefined {
  return steps.find((s) => !usedIds.has(s.step.id) && isArrivalElementor(s.step));
}

export interface PagesDirectoryRenderArgs {
  stepPages?: ExecutedStep;
  publishChapter?: number;
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

/** Renders 3.1: the Pages list and the Add Page button. */
export function renderPagesDirectory(args: PagesDirectoryRenderArgs): string {
  const { stepPages, publishChapter, renderScreenshot, missingNote } = args;
  let md = `## 3. Pages & Content\n\n`;
  md += `**Pages** are the permanent parts of the website: Home, About, Services, Contact, and similar screens. Elementor is the tool that changes how those pages look. This chapter shows where the pages live, how to add a new one, and how to open an existing page in the editor.\n\n`;
  md += `### 3.1 The Pages Directory\n`;
  md += `1. In the left sidebar, click **Pages → All Pages**.\n`;
  md += `2. The list shows every page, its status (Published or Draft), author, and date.\n`;
  md += `3. Use the search box above the list to find a page by name, and use the status links to show only Published or Draft pages.\n`;
  if (publishChapter) {
    md += `4. To create a page, click **Add Page** [Add Page]. On some WordPress versions this button is labeled **Add New Page**. A blank page editor opens. This guide does not show the editor here; Chapter ${publishChapter} covers saving, updating, and publishing.\n\n`;
  } else {
    md += `4. To create a page, click **Add Page** [Add Page]. On some WordPress versions this button is labeled **Add New Page**. Give your new page a title, click **Edit with Elementor** to design it visually, and click **Publish** in the top-right bar when ready to go live.\n\n`;
  }
  md += `The screenshot outlines the Add Page button. The list behind it is the same directory you will use to find an existing page:\n\n`;
  md +=
    renderScreenshot(
      stepPages,
      "All Pages Directory with Add Page",
      "3.1",
    ) || missingNote;
  return md;
}

export interface EntryMethodBRenderArgs {
  stepEntryMethodB?: ExecutedStep;
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

/** Renders 3.2: open an existing page from its Pages-row Elementor link. */
export function renderEntryMethodB(args: EntryMethodBRenderArgs): string {
  const { stepEntryMethodB, renderScreenshot, missingNote } = args;
  let md = `### 3.2 Edit an Existing Page in Elementor\n`;
  md += `Use this route when you already know which page you want to change:\n\n`;
  md += `1. Open **Pages → All Pages**.\n`;
  md += `2. Hover your mouse over the page row you want to edit. Its quick links appear below the page name.\n`;
  md += `3. Click the **Edit with Elementor** link [Edit with Elementor] in that row.\n`;
  md += `4. Elementor opens that exact page. Chapter 4 explains the editor screen before you change anything.\n\n`;
  md += `The screenshot outlines the Edit with Elementor link inside the page row:\n\n`;
  md +=
    renderScreenshot(
      stepEntryMethodB,
      "Pages Directory with Edit with Elementor Row Link",
      "3.2",
    ) || missingNote;
  return md;
}

export interface ArrivalElementorRenderArgs {
  stepArrivalElementor?: ExecutedStep;
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

/** Renders 3.3: open the editor from the live public site. */
export function renderArrivalElementor(args: ArrivalElementorRenderArgs): string {
  const { stepArrivalElementor, renderScreenshot, missingNote } = args;
  let md = `### 3.3 Edit from the Live Site\n`;
  md += `This route is useful when you are already looking at the public website and spot something to change:\n\n`;
  md += `1. In the top admin toolbar, hover over your website name [Site Name], then click **Visit Site**.\n`;
  md += `2. The live public page opens, with the top admin toolbar still visible because you are logged in.\n`;
  md += `3. In that toolbar, click **Edit with Elementor** [Edit with Elementor].\n`;
  md += `4. Elementor opens the same page in the visual editor.\n\n`;
  md += `The screenshot outlines the Edit with Elementor button on the live site:\n\n`;
  md +=
    renderScreenshot(
      stepArrivalElementor,
      "Live Public Website with Edit with Elementor Shortcut",
      "3.3",
    ) || missingNote;
  md += `You now know how to find a page and open it. The next chapter walks through the editor so you can recognize the panel, canvas, and preview controls before making a change.\n\n`;
  return md;
}

// ---------------------------------------------------------------------------
// CLI: `capture-section entry`. Runs ONLY this section: one browser, then
// per step navigate → annotate → capture. No login when a saved session
// exists (WP_STORAGE_STATE, default .cache/), no other sections, no
// synthesis. Usage:
//   npx tsx lib/sections/section-3-entry.ts entry [site-url]
// Env: WP_URL, WP_USER, WP_PASS (first run only), WP_STORAGE_STATE,
//      EL1_OUT_DIR analogy: ENTRY_OUT_DIR (default
//      docs/screenshots/section-3-entry).
// ---------------------------------------------------------------------------

const ENTRY_STEP_KEYS = ["visit-site", "arrival-elementor", "entry-method-b"] as const;

async function captureSectionEntry(): Promise<void> {
  const started = Date.now();
  const since = (t: number): string => `${Date.now() - t}ms`;
  const { chromium } = await import("playwright");
  const fs = await import("node:fs");
  const path = await import("node:path");
  const outDir = process.env.ENTRY_OUT_DIR || "docs/screenshots/section-3-entry";
  fs.mkdirSync(outDir, { recursive: true });
  const tBrowser = Date.now();
  const browser = await chromium.launch({
    headless: browserHeadless(),
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  });
  const sessionPath =
    process.env.WP_STORAGE_STATE || path.join(process.cwd(), ".cache", "wp-session.json");
  const siteUrl = (process.env.WP_URL || "https://gx.six.my").replace(/\/+$/, "");
  const newContext = async () => {
    try {
      const raw = fs.readFileSync(sessionPath, "utf-8");
      JSON.parse(raw);
      return await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        storageState: sessionPath,
      });
    } catch {
      return await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    }
  };
  const context = await newContext();
  const page = await context.newPage();
  const loggedIn = async (): Promise<boolean> => {
    await page.goto(`${siteUrl}/wp-admin/`, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => undefined);
    return !page.url().includes("wp-login");
  };
  if (!(await loggedIn())) {
    const username = process.env.WP_USER;
    const password = process.env.WP_PASS;
    if (!username || !password) {
      await browser.close();
      console.error("Not logged in and WP_USER/WP_PASS are not set. Export them once; the session is then reused.");
      process.exit(2);
    }
    await page.goto(`${siteUrl}/wp-login.php`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.fill("#user_login", username);
    await page.fill("#user_pass", password);
    await page.click("#wp-submit");
    await page.waitForURL("**/wp-admin/**", { timeout: 30000 });
    fs.mkdirSync(path.dirname(sessionPath), { recursive: true });
    await context.storageState({ path: sessionPath });
    console.log(`stage browser-start: ok (${since(tBrowser)}, session saved)`);
  } else {
    console.log(`stage browser-start: ok (${since(tBrowser)}, reused session)`);
  }
  const origin = publicSiteOrigin(siteUrl);
  const targets: Record<string, { url: string; label: string }> = {
    "visit-site": { url: `${siteUrl}/wp-admin/index.php`, label: "Site Name + Visit Site Shortcut" },
    "arrival-elementor": { url: `${origin}/`, label: "Edit with Elementor" },
    "entry-method-b": { url: `${siteUrl}/wp-admin/edit.php?post_type=page`, label: "Edit with Elementor" },
  };
  for (let i = 0; i < ENTRY_STEP_KEYS.length; i++) {
    const key = ENTRY_STEP_KEYS[i];
    const tStep = Date.now();
    try {
      await page.goto(targets[key].url, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForTimeout(1200);
      const ann =
        key === "visit-site"
          ? await annotateEntryMethodA(page)
          : key === "arrival-elementor"
            ? await annotateArrivalElementor(page)
            : await annotateEntryMethodB(page);
      if (ann.count === 0) {
        console.log(`step ${i + 1} ${targets[key].label}: skipped (target not found) (${since(tStep)})`);
        continue;
      }
      const shot =
        key === "visit-site"
          ? await captureEntryMethodAScreenshot(page)
          : key === "arrival-elementor"
            ? await captureArrivalElementorScreenshot(page)
            : await captureEntryMethodBScreenshot(page);
      if (!shot) throw new Error("capture returned no buffer");
      const file = path.join(outDir, `step-${i + 1}-${key}.png`);
      fs.writeFileSync(file, shot);
      console.log(`step ${i + 1} ${targets[key].label}: ok (${since(tStep)})`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.log(`step ${i + 1} ${targets[key].label}: failed (${detail}) (${since(tStep)})`);
    }
  }
  await browser.close();
  console.log(`total: ${since(started)}`);
}

const invokedAsCaptureEntry =
  typeof process.argv[1] === "string" && process.argv[1].endsWith("section-3-entry.ts");
if (invokedAsCaptureEntry) {
  const sectionArg = process.argv[2];
  if (sectionArg !== "entry") {
    console.error("Usage: npx tsx lib/sections/section-3-entry.ts entry [site-url]");
    process.exit(2);
  }
  const siteOverride = process.argv[3];
  if (siteOverride) process.env.WP_URL = siteOverride;
  captureSectionEntry().catch((error) => {
    console.error(`capture-section entry failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
