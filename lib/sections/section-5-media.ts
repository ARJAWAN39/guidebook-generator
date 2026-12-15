import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";
import { dismissBlockingModals } from "./editor-recovery";

/**
 * Section 5 Media — library, uploader, view switch, search, attachment
 * details, image editor (section-5-media.ts).
 *
 * Every figure is pre-click: the box lands on the control the reader should
 * use next. The scan never uploads, deletes, crops, edits, or saves a file.
 * The Attachment Details and Edit Image figures reuse one existing image;
 * opening its details modal is a read-only preview and is closed afterwards.
 *
 * gx field check 2026-10-18 (WordPress 7.1.3, Astra):
 * - The page-title button is "Add Media File" (not "Add New").
 * - The uploader's file picker is the visible input #plupload-browse-button.
 * - The library opens in grid view; the two view icons are one .view-switch
 *   group and must be boxed together.
 * - The search box is #media-search-input.
 * - A library tile is .attachments .attachment; clicking it opens the
 *   Attachment details modal with an Edit Image button for images.
 * - "Uploaded by" contains the client login and must be masked.
 * - The Image Optimizer CTA and both Elementor AI buttons are plugin chrome;
 *   hide them so the figures teach core WordPress controls only.
 */

export const MEDIA_SECTION_TITLE = "16. Media";

const MEDIA_STEPS = [
  "library",
  "add-media",
  "select-files",
  "view-switch",
  "search",
  "details",
  "edit-image",
] as const;

type MediaStepKey = (typeof MEDIA_STEPS)[number];

/**
 * Media steps are always the module's own media-* ids. Do not claim random
 * "media" steps from a legacy or LLM plan: the chapter's renderer selects
 * exact keys and an unowned decoy must stay unclaimed.
 */
export function isMediaStep(step: PlanStep): boolean {
  return step.id.startsWith("media-");
}

function mediaStep(
  id: MediaStepKey,
  stepNumber: number,
  title: string,
  instruction: string,
  urlPath: string,
  highlightSelector: string,
  label: string,
  calloutNote: string,
  prepareBeforeAnalysis = false,
): PlanStep {
  return {
    id: `media-${id}`,
    stepNumber,
    sectionTitle: MEDIA_SECTION_TITLE,
    title,
    instruction,
    urlPath,
    action: "click",
    highlightSelectors: [highlightSelector],
    labels: [label],
    figureCaption: `Figure ${stepNumber} — ${title}`,
    calloutNote,
    preferPlanHighlights: true,
    prepareBeforeAnalysis,
  };
}

export const buildMediaSteps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps: PlanStep[] = [
    mediaStep(
      "library",
      i++,
      "Media Library",
      "In the left admin menu, click Media [Media Library], then choose Library to see every image, video, and document uploaded to the site.",
      "upload.php",
      "#menu-media > a",
      "Media Library",
      "The Media Library stores files used by pages and posts. Deleting a file here can break a page that uses it.",
    ),
    mediaStep(
      "add-media",
      i++,
      "Add Media File",
      "On the Media Library screen, click Add Media File [Add Media File] to open the uploader.",
      "upload.php",
      "a.page-title-action",
      "Add Media File",
      "Add Media File uploads a new file. To change an existing file, open it in the library instead.",
    ),
    mediaStep(
      "select-files",
      i++,
      "Select Files",
      "Click Select Files [Select Files] and choose a file from your computer. You can also drag files into the dashed drop area.",
      "media-new.php",
      "#plupload-browse-button",
      "Select Files",
      "Use a descriptive file name before uploading. WordPress keeps that name in the file URL.",
    ),
    mediaStep(
      "view-switch",
      i++,
      "Grid and List View",
      "Use the Grid and List View icons [Grid and List View] to switch between thumbnails and a table with file names, dates, and authors.",
      "upload.php",
      ".view-switch",
      "Grid and List View",
      "Grid view is best for pictures. List view is easier when you need to find a file by name or date.",
    ),
    mediaStep(
      "search",
      i++,
      "Search Media",
      "Type a file name or title into Search Media [Search Media] and press Enter to narrow the library.",
      "upload.php",
      "#media-search-input",
      "Search Media",
      "Search looks at the file name and title. Clear the box and press Enter to see everything again.",
    ),
    mediaStep(
      "details",
      i++,
      "Attachment Details",
      "Click an image in the library [Attachment Details] to open its details. Do not click the checkbox; that selects the file for bulk actions.",
      "upload.php",
      ".attachments .attachment",
      "Attachment Details",
      "Attachment Details shows the file name, size, dimensions, file URL, and where the file is used. Review it before copying or editing.",
    ),
    mediaStep(
      "edit-image",
      i++,
      "Edit Image",
      "In Attachment Details, click Edit Image [Edit Image] to crop, rotate, or scale an image. Close the editor without saving if you only want to look.",
      "upload.php",
      "button.edit-attachment",
      "Edit Image",
      "Editing an image changes it everywhere it is used. Make a copy first if the original must stay unchanged; this chapter never saves an edit.",
      true,
    ),
  ];
  return { steps, nextIndex: i };
};

const mediaDialogPages = new WeakSet<Page>();

/** Accept beforeunload if a browser asks while leaving a WordPress screen. */
function ensureMediaDialogHandler(page: Page): void {
  if (mediaDialogPages.has(page)) return;
  mediaDialogPages.add(page);
  page.on("dialog", async (dialog) => {
    if (dialog.type() === "beforeunload") {
      await dialog.accept().catch(() => undefined);
    } else {
      await dialog.dismiss().catch(() => undefined);
    }
  });
}

async function parkMediaMouse(page: Page): Promise<void> {
  await page.mouse.move(720, 500).catch(() => undefined);
  await page.waitForTimeout(250);
}

function adminBase(page: Page): string {
  try {
    return `${new URL(page.url()).origin}/wp-admin/`;
  } catch {
    return "/wp-admin/";
  }
}

async function clearMediaTargets(page: Page): Promise<void> {
  await page.evaluate(() => {
    const stale = document.querySelectorAll("[data-media-target]");
    for (let i = 0; i < stale.length; i++) stale[i].removeAttribute("data-media-target");
  }).catch(() => undefined);
}

async function clearMediaAnnotations(page: Page): Promise<void> {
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

/** Wait for an admin screen, uploader, or attachment modal to settle. */
export async function waitForMediaStable(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const bar = document.querySelector("#wpadminbar");
    const menu = document.querySelector("#adminmenu");
    if (!bar || !menu) return false;
    return Boolean(
      document.querySelector(".attachments, #plupload-browse-button, button.edit-attachment, a.page-title-action"),
    );
  }, { timeout: 25000 }).catch(() => undefined);
  await page.waitForTimeout(700);
}

async function mediaWaitForLibrary(page: Page): Promise<boolean> {
  await page.waitForSelector(".attachments, a.page-title-action", {
    state: "attached",
    timeout: 20000,
  }).catch(() => undefined);
  await page.waitForTimeout(500);
  return (await page.locator(".attachments, a.page-title-action").count().catch(() => 0)) > 0;
}

/**
 * Hide plugin promotion chrome that is unrelated to the media lesson: the
 * Elementor Image Optimizer CTA, the top Elementor AI button, and the AI
 * action in Attachment Details. Visual cleanup only; no file data changes.
 */
async function cleanMediaChrome(page: Page): Promise<void> {
  await page.evaluate(() => {
    const notices = document.querySelectorAll(".notice.e-notice--cta");
    for (let i = 0; i < notices.length; i++) (notices[i] as HTMLElement).style.display = "none";

    const controls = document.querySelectorAll("a, button");
    for (let i = 0; i < controls.length; i++) {
      const el = controls[i] as HTMLElement;
      const text = (el.innerText || "").replace(/\s+/g, " ").trim();
      if (text === "Generate with Elementor AI" || text === "Edit with Elementor AI") {
        el.style.display = "none";
      }
    }

    const ai = document.querySelector("#e-image-ai-attachment-details") as HTMLElement | null;
    if (ai) ai.style.display = "none";
  }).catch(() => undefined);
  await page.waitForTimeout(300);
}

async function tagMediaTarget(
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
      el.setAttribute("data-media-target", tag);
      return true;
    }
    return false;
  }, { sel: selector, tag: key, exact: exactText }).catch(() => false);
}

/** First real raster image tile in the grid (prefers jpg/png/webp/gif over svg/video/doc icons so Edit Image exists). */
async function firstImageTile(page: Page): Promise<Locator | null> {
  await page.waitForSelector(".attachments .attachment, ul.attachments li, .media-frame-content .attachment", {
    state: "visible",
    timeout: 8000,
  }).catch(() => undefined);
  const rasterIndex = await page
    .evaluate(() => {
      const nodes = document.querySelectorAll(".attachments .attachment, ul.attachments li, .media-frame-content .attachment");
      for (let i = 0; i < nodes.length; i++) {
        const img = nodes[i].querySelector("img") as HTMLImageElement | null;
        if (!img) continue;
        const src = (img.getAttribute("src") || "").toLowerCase();
        if (!src || src.includes("/wp-includes/images/media/")) continue;
        if (/\.(jpe?g|png|webp|gif)(\?|#|$)/i.test(src)) return i;
      }
      return -1;
    })
    .catch(() => -1);
  if (rasterIndex >= 0) {
    return page.locator(".attachments .attachment, ul.attachments li, .media-frame-content .attachment").nth(rasterIndex);
  }
  const tiles = page.locator(".attachments .attachment, ul.attachments li, .media-frame-content .attachment").filter({
    has: page.locator("img"),
  });
  let count = await tiles.count().catch(() => 0);
  if (count < 1) {
    const anyTile = page.locator(".attachments .attachment, ul.attachments li, .media-frame-content .attachment");
    count = await anyTile.count().catch(() => 0);
    if (count < 1) return null;
    return anyTile.first();
  }
  return tiles.first();
}

async function tagFirstImageTile(page: Page, key: string): Promise<boolean> {
  const tile = await firstImageTile(page);
  if (!tile) return false;
  return tile.evaluate((el, tag) => {
    el.setAttribute("data-media-target", tag);
    return true;
  }, key).catch(() => false);
}

/**
 * Open one existing image's Attachment details modal. This is only a preview;
 * nothing is uploaded, edited, saved, or deleted. Idempotent so the runner may
 * call prepare before analysis and again before capture.
 */
async function openFirstImageDetails(page: Page): Promise<boolean> {
  const modal = page.locator(".media-modal");
  const edit = page.locator("button.edit-attachment, a.edit-attachment").first();
  if ((await modal.isVisible().catch(() => false)) && (await edit.isVisible().catch(() => false))) {
    return true;
  }

  const base = adminBase(page);
  if (!/\/wp-admin\/upload\.php\?(?:[^#]*&)?mode=grid(?:[&#]|$)/.test(page.url())) {
    await page.goto(new URL("upload.php?mode=grid", base).toString(), {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    }).catch(() => undefined);
  }
  await waitForMediaStable(page);
  await cleanMediaChrome(page);
  // ERR-023: Dismiss floating onboarding/Site Kit popovers BEFORE clicking top-left media tiles.
  await dismissBlockingModals(page, "media:open-details");

  if ((await modal.isVisible().catch(() => false)) && (await edit.isVisible().catch(() => false))) {
    return true;
  }

  await page.waitForSelector(".attachments .attachment, ul.attachments li, .media-frame-content .attachment", {
    state: "visible",
    timeout: 8000,
  }).catch(() => undefined);

  // Rank raster image tiles (jpg/png/gif first, then webp, then any non-icon image) so we can try
  // multiple tiles if the first attachment is an SVG/PDF/unsupported format lacking Edit Image.
  const tileIndices = await page
    .evaluate(() => {
      const nodes = document.querySelectorAll(".attachments .attachment, ul.attachments li, .media-frame-content .attachment");
      const primary: number[] = [];
      const secondary: number[] = [];
      const fallback: number[] = [];
      for (let i = 0; i < nodes.length; i++) {
        const img = nodes[i].querySelector("img") as HTMLImageElement | null;
        if (!img) continue;
        const src = (img.getAttribute("src") || "").toLowerCase();
        if (!src || src.includes("/wp-includes/images/media/")) continue;
        if (/\.(jpe?g|png|gif)(\?|#|$)/i.test(src)) primary.push(i);
        else if (/\.webp(\?|#|$)/i.test(src)) secondary.push(i);
        else if (!/\.svg(\?|#|$)/i.test(src)) fallback.push(i);
      }
      return primary.concat(secondary, fallback).slice(0, 6);
    })
    .catch(() => [] as number[]);

  const tileLoc = page.locator(".attachments .attachment, ul.attachments li, .media-frame-content .attachment");
  if (tileIndices.length === 0) {
    const first = await firstImageTile(page);
    if (!first) {
      process.stdout.write("[section-5-media:prepare:edit-image] no image tile found; refusing to open a non-image\n");
      return false;
    }
    await first.scrollIntoViewIfNeeded().catch(() => undefined);
    await first.click({ timeout: 8000 }).catch(() => undefined);
    await page.waitForSelector(".media-modal", { state: "visible", timeout: 10000 }).catch(() => undefined);
    await edit.waitFor({ state: "visible", timeout: 6000 }).catch(() => undefined);
    if (await edit.isVisible().catch(() => false)) {
      process.stdout.write("[section-5-media:prepare:edit-image] opened Attachment details preview; nothing saved\n");
      return true;
    }
    process.stdout.write("[section-5-media:prepare:edit-image] Attachment details did not expose Edit Image\n");
    return false;
  }

  for (let t = 0; t < tileIndices.length; t++) {
    const idx = tileIndices[t];
    // Close any open modal from a previous non-editable tile before clicking the next tile
    if (await modal.isVisible().catch(() => false)) {
      const closeBtn = page.locator(".media-modal .media-modal-close").first();
      if (await closeBtn.isVisible().catch(() => false)) {
        await closeBtn.click({ timeout: 3000 }).catch(() => undefined);
      } else {
        await page.keyboard.press("Escape").catch(() => undefined);
      }
      await page.waitForTimeout(350).catch(() => undefined);
    }

    const tile = tileLoc.nth(idx);
    await tile.scrollIntoViewIfNeeded().catch(() => undefined);
    await tile.click({ timeout: 8000 }).catch(() => undefined);
    await page.waitForSelector(".media-modal", { state: "visible", timeout: 10000 }).catch(() => undefined);
    await edit.waitFor({ state: "visible", timeout: 4500 }).catch(() => undefined);
    await page.waitForTimeout(450).catch(() => undefined);

    if (await edit.isVisible().catch(() => false)) {
      process.stdout.write(`[section-5-media:prepare:edit-image] opened Attachment details preview on tile #${idx}; nothing saved\n`);
      return true;
    }
    process.stdout.write(`[section-5-media:prepare:edit-image] tile #${idx} did not expose Edit Image; trying next image tile\n`);
  }

  process.stdout.write("[section-5-media:prepare:edit-image] Attachment details did not expose Edit Image across candidate tiles\n");
  return false;
}

export async function prepareMediaStep(page: Page, stepKey: string): Promise<void> {
  ensureMediaDialogHandler(page);
  await waitForMediaStable(page);
  await parkMediaMouse(page);
  await clearMediaTargets(page);

  if (!MEDIA_STEPS.includes(stepKey as MediaStepKey)) {
    throw new Error(`section-5-media: unknown step "${stepKey}"`);
  }
  await dismissBlockingModals(page, `media:${stepKey}`);
  await cleanMediaChrome(page);

  if (stepKey === "library") {
    await ensureAdminMenuUnfolded(page);
    const tagged = await tagMediaTarget(page, "#menu-media > a", stepKey);
    if (!tagged) process.stdout.write(`[section-5-media:prepare:${stepKey}] Media menu item not found\n`);
    return;
  }

  if (stepKey === "add-media") {
    if (!(await mediaWaitForLibrary(page))) {
      process.stdout.write(`[section-5-media:prepare:${stepKey}] Media Library screen did not settle\n`);
      return;
    }
    // WP 6.8+ uses "Add Media File"; WP 6.4–6.7 uses "Add New Media File" or "Add New".
    let tagged = await tagMediaTarget(page, "a.page-title-action", stepKey, "Add Media File");
    if (!tagged) tagged = await tagMediaTarget(page, "a.page-title-action", stepKey);
    if (!tagged) process.stdout.write(`[section-5-media:prepare:${stepKey}] Add Media File button not found\n`);
    return;
  }

  if (stepKey === "select-files") {
    await page.waitForSelector("#plupload-browse-button, input[type='file'], #drag-drop-area, .upload-flash-bypass a", {
      state: "visible",
      timeout: 8000,
    }).catch(() => undefined);
    let tagged = await tagMediaTarget(page, "#plupload-browse-button", stepKey);
    if (!tagged) tagged = await tagMediaTarget(page, "input[type='file'], #drag-drop-area, .upload-flash-bypass a, button.browser", stepKey);
    if (!tagged) process.stdout.write(`[section-5-media:prepare:${stepKey}] Select Files button not found\n`);
    return;
  }

  if (stepKey === "view-switch") {
    await page.waitForSelector(".view-switch, a.view-grid, a.view-list, .media-toolbar", {
      state: "visible",
      timeout: 8000,
    }).catch(() => undefined);
    let tagged = await tagMediaTarget(page, ".view-switch", stepKey);
    if (!tagged) tagged = await tagMediaTarget(page, "a.view-grid, a.view-list, .media-toolbar-secondary", stepKey);
    if (!tagged) process.stdout.write(`[section-5-media:prepare:${stepKey}] Grid/list view switch not found\n`);
    return;
  }

  if (stepKey === "search") {
    await page.waitForSelector("#media-search-input, .search-form input, input.search, input[type='search']", {
      state: "visible",
      timeout: 8000,
    }).catch(() => undefined);
    let tagged = await tagMediaTarget(page, "#media-search-input", stepKey);
    if (!tagged) tagged = await tagMediaTarget(page, ".search-form input, input.search, input[type='search']", stepKey);
    if (!tagged) process.stdout.write(`[section-5-media:prepare:${stepKey}] Search Media box not found\n`);
    return;
  }

  if (stepKey === "details") {
    if (!(await mediaWaitForLibrary(page))) {
      process.stdout.write(`[section-5-media:prepare:${stepKey}] Media Library grid did not settle\n`);
      return;
    }
    const tagged = await tagFirstImageTile(page, stepKey);
    if (!tagged) process.stdout.write(`[section-5-media:prepare:${stepKey}] no image tile found for Attachment Details\n`);
    return;
  }

  if (stepKey === "edit-image") {
    const ready = await openFirstImageDetails(page);
    if (!ready) return;
    await cleanMediaChrome(page);
    let tagged = await tagMediaTarget(page, "button.edit-attachment, a.edit-attachment", stepKey);
    if (!tagged) tagged = await tagMediaTarget(page, ".media-modal button, .media-modal a", stepKey, "Edit Image");
    if (!tagged) process.stdout.write(`[section-5-media:prepare:${stepKey}] Edit Image button not found\n`);
    return;
  }
}

export interface MediaAnnotationResult {
  count: number;
  labels: string[];
}

interface MediaBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function mediaMeasure(page: Page, stepKey: string): Promise<MediaBox | null> {
  return page.evaluate((key: string) => {
    const el = document.querySelector('[data-media-target="' + key + '"]') as HTMLElement | null;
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

type ArrowSide = "left" | "right" | "above" | "below";

/** Draw one red target box and one straight pointer, in the same visual
 * language as the other chapters. Media targets are often large tiles or
 * toolbar groups, so the pointer is compact and never covers a row label. */
export async function annotateMediaStep(page: Page, stepKey: string): Promise<MediaAnnotationResult> {
  const labels: Record<string, string> = {
    library: "Media Library",
    "add-media": "Add Media File",
    "select-files": "Select Files",
    "view-switch": "Grid and List View",
    search: "Search Media",
    details: "Attachment Details",
    "edit-image": "Edit Image",
  };
  const preferred: Record<string, ArrowSide> = {
    library: "right",
    "add-media": "right",
    "select-files": "right",
    "view-switch": "below",
    search: "above",
    details: "above",
    "edit-image": "right",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-5-media: unknown step "${stepKey}"`);
  await clearMediaAnnotations(page);
  const hit = await mediaMeasure(page, stepKey);
  if (!hit) {
    process.stdout.write(`[section-5-media:annotate:${stepKey}] target stamp missing or hidden\n`);
    return { count: 0, labels: [] };
  }
  const vp = page.viewportSize();
  const vw = vp?.width ?? 1440;
  const vh = vp?.height ?? 1000;
  if (hit.x >= vw || hit.y >= vh || hit.x + hit.width <= 0 || hit.y + hit.height <= 0) {
    process.stdout.write(`[section-5-media:annotate:${stepKey}] target is off-screen\n`);
    return { count: 0, labels: [] };
  }

  const boxLeft = Math.max(0, hit.x - 2);
  const boxTop = Math.max(0, hit.y - 2);
  const boxRight = Math.min(vw, hit.x + hit.width + 2);
  const boxBottom = Math.min(vh, hit.y + hit.height + 2);
  const full = { left: boxLeft, top: boxTop, width: boxRight - boxLeft, height: boxBottom - boxTop };

  const horizontalW = 60;
  const horizontalH = 24;
  const verticalW = 24;
  const verticalH = 20;
  const gap = 6;
  const canRight = vw - boxRight >= horizontalW + gap + 4;
  const canLeft = boxLeft >= horizontalW + gap + 4;
  const canBelow = vh - boxBottom >= verticalH + gap + 4;
  const canAbove = boxTop >= verticalH + gap + 4;
  const fallback: ArrowSide[] = ["right", "left", "below", "above"];
  const order = [preferred[stepKey], ...fallback.filter((s) => s !== preferred[stepKey])];
  let side: ArrowSide = preferred[stepKey];
  for (const candidate of order) {
    if (candidate === "right" && canRight) { side = candidate; break; }
    if (candidate === "left" && canLeft) { side = candidate; break; }
    if (candidate === "below" && canBelow) { side = candidate; break; }
    if (candidate === "above" && canAbove) { side = candidate; break; }
  }

  const centerX = (boxLeft + boxRight) / 2;
  const centerY = (boxTop + boxBottom) / 2;
  const aw = side === "left" || side === "right" ? horizontalW : verticalW;
  const ah = side === "left" || side === "right" ? horizontalH : verticalH;
  let ax = 0;
  let ay = 0;
  if (side === "right") {
    ax = boxRight + gap;
    ay = centerY - ah / 2;
  } else if (side === "left") {
    ax = boxLeft - gap - aw;
    ay = centerY - ah / 2;
  } else if (side === "above") {
    ax = centerX - aw / 2;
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
    let arrow = "";
    if (dir === "right") {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + (aw - 2) + '" y1="' + cy + '" x2="20" y2="' + cy + '" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + (aw - 2) + '" y1="' + cy + '" x2="20" y2="' + cy + '" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M4,' + cy + ' L20,' + (cy - 8) + ' L20,' + (cy + 8) + ' Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else if (dir === "left") {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="2" y1="' + cy + '" x2="' + (aw - 20) + '" y2="' + cy + '" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="2" y1="' + cy + '" x2="' + (aw - 20) + '" y2="' + cy + '" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M' + (aw - 4) + ',' + cy + ' L' + (aw - 20) + ',' + (cy - 8) + ' L' + (aw - 20) + ',' + (cy + 8) + ' Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else if (dir === "above") {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + cx + '" y1="2" x2="' + cx + '" y2="' + (ah - 10) + '" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + cx + '" y1="2" x2="' + cx + '" y2="' + (ah - 10) + '" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M' + cx + ',' + (ah - 2) + ' L' + (cx - 8) + ',' + (ah - 10) + ' L' + (cx + 8) + ',' + (ah - 10) + ' Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + cx + '" y1="' + (ah - 2) + '" x2="' + cx + '" y2="10" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + cx + '" y1="' + (ah - 2) + '" x2="' + cx + '" y2="10" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M' + cx + ',2 L' + (cx - 8) + ',10 L' + (cx + 8) + ',10 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    }
    if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
  }, { b: full, a: { x: ax, y: ay, w: aw, h: ah }, dir: side });

  return { count: 1, labels: [label] };
}

/** Mask the client login in the admin bar and the modal's Uploaded by row.
 * No file data is changed; masking is applied only to the screenshot. */
export async function captureMediaScreenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
  const masks: Locator[] = [...(mask ?? [])];
  const account = page.locator("#wp-admin-bar-my-account");
  if (await account.count().catch(() => 0)) masks.push(account);
  const uploadedByLink = page.locator(".attachment-info .uploaded-by a, .media-sidebar .uploaded-by a");
  if (await uploadedByLink.count().catch(() => 0)) {
    masks.push(uploadedByLink);
  } else {
    const uploadedBy = page.locator(".attachment-info .uploaded-by, .media-sidebar .uploaded-by");
    if (await uploadedBy.count().catch(() => 0)) masks.push(uploadedBy);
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

/** Clear marks and close the preview modal. No media operation is reverted
 * because none was performed; nothing was uploaded, edited, saved, or deleted. */
export async function restoreMediaStep(page: Page, stepKey: string): Promise<void> {
  await clearMediaTargets(page);
  await clearMediaAnnotations(page);
  await parkMediaMouse(page);

  if (stepKey === "edit-image") {
    const close = page.locator(".media-modal-close").first();
    if (await close.isVisible().catch(() => false)) {
      await close.click({ timeout: 4000 }).catch(() => undefined);
      await page.waitForTimeout(400);
    } else if (await page.locator(".media-modal").isVisible().catch(() => false)) {
      await page.keyboard.press("Escape").catch(() => undefined);
      await page.waitForTimeout(400);
    }
    process.stdout.write("[section-5-media:restore:edit-image] closed Attachment details preview; no file changed\n");
  }
}

export interface MediaRenderArgs {
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

export function renderMediaSection(args: MediaRenderArgs): string {
  const { steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 16. Media\n\n`;
  md += `The Media Library stores the images, videos, and documents used across the site. Upload a file once, then reuse it in pages, posts, and other content.\n\n`;
  md += `> Uploading adds a file to the Media Library immediately. Editing or deleting it affects every page that uses it, so check where it appears before you change it.\n\n`;
  const keys: MediaStepKey[] = ["library", "add-media", "select-files", "view-switch", "search", "details", "edit-image"];
  const fallbackLabels = ["Media Library", "Add Media File", "Select Files", "Grid and List View", "Search Media", "Attachment Details", "Edit Image"];
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`media-${keys[i]}`);
    const label = step?.step.labels?.join(" + ") || fallbackLabels[i];
    md += `### 16.${i + 1} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, `16.${i + 1}`) || missingNote;
  }
  md += `\n**Before you upload.** Use a descriptive file name, keep the file within the host's upload limit, and fill in Alternative Text for every image. Use the Title, Caption, and Description fields only when they help readers. To place a file in a page, use the page editor's media button or copy its File URL from Attachment Details.\n\n`;
  md += `**After you upload or change a file.** Open the page or post that uses it on the live site and check the result. If the old image still appears, clear your site's cache and refresh the page in a private window.\n\n`;
  md += `**Before you delete or edit.** Check where a file is used first. Never click **Delete permanently** unless you are certain the file is unused: that removes it from the library and can leave a broken image on a live page. Editing an image changes it everywhere; make a copy first if the original must stay unchanged.\n`;
  md += `**Stay in your lane.** Browsing the library is safe, but do not open Plugins, Themes, Users, or Settings to fix an upload problem. Those areas can take the site offline and are covered in their own chapters; ask the developer instead.\n`;
  return md;
}

export const mediaSection: SectionModule = {
  id: "section-5-media",
  title: "Media",
  guideTitle: "16. Media",
  tocLine: `- [16. Media](#16-media)`,
  takes: [{ key: "steps", slot: "media", match: (s) => isMediaStep(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderMediaSection({
      steps: taken.steps,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildMediaSteps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isMediaStep(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isMediaStep(s.step));
  },
};
