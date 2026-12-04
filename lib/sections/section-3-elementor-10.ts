import { browserHeadless } from "../scans/config";
import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";
import { waitForEl1Stable, waitForEl1Progress } from "./section-3-elementor-1";
import { allowHeroVideo } from "./section-3-entry";
import { closeFloatingStructurePanel, dismissBlockingModals, resetEditorWorkspace } from "./editor-recovery";

/**
 * Section 3 Elementor 10 — Widget Panel (section-3-elementor-10.ts).
 *
 * Owns the left Elements panel only: tabs (Widgets/Components/Globals),
 * Globals tab, widget search, widget grid. Moved out of section-3-elementor-1
 * so each guidebook topic has exactly one file. Mirrors the el1 pattern:
 * builders, matchers, prepare/annotate/capture/restore, render, section
 * module, capture-section CLI. No new frameworks.
 *
 * Selectors verified against the LIVE gx.site editor (Elementor MUI
 * panel UI): .elementor-component-tab, search
 * #elementor-panel-elements-search-input, tiles .elementor-element-wrapper.
 */

export const EL10_SECTION_TITLE = "5. Widget Panel (Left Sidebar)";

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

/** Section membership: widget-panel steps only (id prefix, else title). */
export function isEl10Step(step: PlanStep): boolean {
  if (step.id.startsWith("el10-")) return true;
  const h = identityHaystack(step);
  if (/wp-login|visit site|view site|live public website|edit\.php|upload\.php|nav-menus|editor overview|el1-|el2-|el3-|el4-|el5-|el6-|el7-|el8-|el9-|el11-/i.test(h)) return false;
  return /panel tabs|widget grid|search box|globals tab|widget panel/i.test(`${step.title} ${step.sectionTitle}`);
}

// ---------------------------------------------------------------------------
// Step builders. One step = one user action. figureCaption renumbered later.
// ---------------------------------------------------------------------------

function el10Step(
  id: string,
  stepNumber: number,
  title: string,
  instruction: string,
  action: PlanStep["action"],
  targetSelector: string | undefined,
  highlightSelectors: string[],
  labels: string[],
  calloutNote: string,
): PlanStep {
  return {
    id: `el10-${id}`,
    stepNumber,
    sectionTitle: EL10_SECTION_TITLE,
    title,
    instruction,
    urlPath: "post.php?post=24&action=elementor",
    action,
    targetSelector,
    highlightSelectors,
    labels,
    figureCaption: `Figure ${stepNumber} — ${title}`,
    calloutNote,
  };
}

export const buildEl10Steps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps = [
    el10Step("tabs", i++, "Panel Tabs — Widgets, Components, Globals", "Look at the very top of the left panel — 3 tabs [Panel Tabs]. Widgets holds single blocks (your everyday toolbox). Click Components to see reusable patterns that update everywhere at once. Click Globals for shared colors and fonts. Finish by clicking back to Widgets — that is where you will work most.",
      "click", ".elementor-component-tab",
      [".elementor-component-tab", ".elementor-component-tab", ".elementor-component-tab"],
      ["Widgets", "Components", "Globals"], "Widgets holds blocks; Components holds patterns; Globals holds site styles."),
    el10Step("globals", i++, "Panel Tabs — Globals", "Click the Globals tab [Globals Tab]. These are shared styles — change a color here and every button and heading using it updates across the whole site. Look, don't change anything yet.",
      "click", ".elementor-component-tab",
      [".elementor-component-tab"], ["Globals"], "Rebrand once here instead of widget by widget."),
    el10Step("search", i++, "Panel Search — Find Widgets", "Click inside the Search Widget box [Search Box] and type any widget name — try Heading as practice. Watch the grid below shrink to matching blocks only. Clear the box (X) to bring everything back. Use search instead of scrolling the long list.",
      "click", "#elementor-panel-elements-search-input",
      ["#elementor-panel-elements-search-input"], ["Search Box"], "Fastest way to find any widget by name."),
    el10Step("grid", i++, "Widget Grid", "Scroll the widgets grid [Widget Grid] in the left panel (such as Heading, Image, Text Editor, Button, Video, or Container). To add one: press and hold a tile, drag it onto the canvas, and release. Try Heading first — it is the safest to practice with.",
      "screenshot", undefined, [".elementor-element-wrapper", "#elementor-panel-elements-wrapper"], ["Widget Grid"], "Every content block starts as a dragged tile."),
  ];
  return { steps, nextIndex: i };
};

export interface El10AnnotationResult {
  count: number;
  labels: string[];
}

/** Interactive setup per step (run before annotate). Stabilizes the editor,
 * then clicks tabs / types. Fail-closed: reload once and throw if the editor
 * never loads, so the step is excluded instead of shooting a spinner. */
export async function prepareEl10Step(page: Page, stepKey: string): Promise<void> {
  let loaded = await waitForEl1Stable(page);
  if (!loaded) {
    process.stdout.write(`[section-3-elementor-10:prepare:${stepKey}] editor not loaded, reloading once\n`);
    await page.reload({ waitUntil: "commit", timeout: 15000 }).catch(() => undefined);
    loaded = await waitForEl1Stable(page);
  }
  if (!loaded) {
    const prog = await waitForEl1Progress(page);
    if (!prog.loaded) {
      throw new Error(`section-3-elementor-10:prepare:${stepKey}: editor failed to load (trend ${prog.trend})`);
    }
  }
  await closeFloatingStructurePanel(page, `el10:${stepKey}`);
  await resetEditorWorkspace(page, { tag: `el10:${stepKey}` });
  await dismissBlockingModals(page, `el10:${stepKey}`);
  // Preview canvas shows behind panels: let the hero video through so it
  // paints instead of staying grey.
  await allowHeroVideo(page);
  try {
    if (stepKey === "tabs") {
      await page.click(".elementor-component-tab:has-text('Components')");
      await page.waitForTimeout(500);
    } else if (stepKey === "globals") {
      await page.click(".elementor-component-tab:has-text('Globals')");
      await page.waitForTimeout(500);
    } else if (stepKey === "search" || stepKey === "grid") {
      const tab = page
        .locator(".elementor-component-tab:has-text('Widgets'), .elementor-panel-navigation-tab:has-text('Elements')")
        .first();
      if (await tab.isVisible({ timeout: 2000 }).catch(() => false)) {
        await tab.click({ timeout: 3000 }).catch(() => undefined);
        await page.waitForTimeout(300);
      }
      await dismissBlockingModals(page, `el10:${stepKey}:after-tab`);
      // Scroll #elementor-panel to the top so Search Widget + top widget tiles are guaranteed in-viewport
      await page.evaluate(() => {
        const scrollers = document.querySelectorAll(
          "#elementor-panel-content-wrapper, #elementor-panel-elements-wrapper, #elementor-panel",
        );
        for (let i = 0; i < scrollers.length; i++) {
          (scrollers[i] as HTMLElement).scrollTop = 0;
        }
      }).catch(() => undefined);
      if (stepKey === "search") {
        const searchInput = page
          .locator("#elementor-panel-elements-search-input, #elementor-panel input[placeholder*='Search' i], #elementor-panel input[type='search']")
          .first();
        await searchInput.scrollIntoViewIfNeeded().catch(() => undefined);
        await searchInput.click({ timeout: 3000 }).catch(() => undefined);
        await searchInput.fill("Heading").catch(() => undefined);
        await page.waitForTimeout(500);
      }
    }
  } catch (error) {
    // Logged, not silent: annotation downstream records actual visibility.
    const detail = error instanceof Error ? error.message : String(error);
    process.stdout.write(`[section-3-elementor-10:prepare:${stepKey}] setup failed (${detail}), annotating current state\n`);
  }
}

/** Restore neutral state after capture (tabs back, search cleared).
 * Throws with section/step/label context when the grid is not back to a
 * verified visible state — restores are never silent. */
export async function restoreEl10Step(page: Page, stepKey: string): Promise<void> {
  const tag = `section-3-elementor-10:restore:${stepKey}`;
  if (stepKey !== "tabs" && stepKey !== "globals" && stepKey !== "search") return;
  try {
    const clickedV4 = await page
      .click(".elementor-component-tab:has-text('Widgets')")
      .then(() => true)
      .catch(() => false);
    if (!clickedV4 && typeof page.locator === "function") {
      const classicTab = page
        .locator(".elementor-panel-navigation-tab:has-text('Elements'), #elementor-panel-header-add-button")
        .first();
      if (await classicTab.isVisible({ timeout: 1500 }).catch(() => false)) {
        await classicTab.click({ timeout: 3000 }).catch(() => false);
      }
    }
    await page.waitForTimeout(300);
    if (stepKey === "search") {
      await page.fill("#elementor-panel-elements-search-input", "");
      await page.waitForTimeout(300);
      const cleared = await page
        .$eval("#elementor-panel-elements-search-input", (e) => (e as HTMLInputElement).value)
        .catch(() => null);
      if (cleared !== "") {
        throw new Error(`${tag}: search box did not clear (Search Box)`);
      }
    }
    const gridVisible = await page.evaluate(() => {
      const v4Tabs = document.querySelectorAll(".elementor-component-tab");
      for (let t = 0; t < v4Tabs.length; t++) {
        const th = v4Tabs[t] as HTMLElement;
        if ((th.innerText || "").trim() === "Widgets" && th.className.indexOf("active") === -1) {
          return false;
        }
      }
      const tiles = document.querySelectorAll(
        ".elementor-element-wrapper, [data-library-element-type], #elementor-panel [draggable='true'], #elementor-panel button",
      );
      for (let i = 0; i < tiles.length; i++) {
        const r = (tiles[i] as HTMLElement).getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return true;
      }
      return false;
    }).catch(() => false);
    if (!gridVisible) {
      throw new Error(`${tag}: widget grid not visible after restore (Search Box)`);
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("section-3-elementor-10:restore:")) throw error;
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`${tag}: restore failed (${detail})`);
  }
}

/** Per-step target definitions: CSS-only selectors (querySelectorAll cannot
 * use Playwright :has-text) plus optional visible-text match per selector. */
const EL10_TARGETS: Record<string, { selectors: string[]; texts: Array<string | null>; labels: string[]; nonEmptyText?: boolean }> = {
  tabs: {
    selectors: [".elementor-component-tab", ".elementor-component-tab", ".elementor-component-tab"],
    texts: ["Widgets", "Components", "Globals"],
    labels: ["Widgets", "Components", "Globals"],
  },
  globals: { selectors: [".elementor-component-tab"], texts: ["Globals"], labels: ["Globals"] },
  search: {
    selectors: [
      "#elementor-panel-elements-search-input",
      "#elementor-panel input[placeholder*='Search' i]",
      "#elementor-panel input[type='search']",
      "#elementor-panel-elements-search-wrapper",
    ],
    texts: [null, null, null, null],
    labels: ["Search Box"],
  },
  grid: {
    selectors: [
      ".elementor-element-wrapper",
      "[data-library-element-type='heading']",
      "#elementor-panel [draggable='true']",
      "#elementor-panel button",
      "#elementor-panel-elements-wrapper",
    ],
    texts: ["Heading", null, "Heading", "Heading", null],
    labels: ["Widget Grid"],
  },
};

/**
 * Section 10 owns its annotation: red outline box + straight pointer arrow
 * per matched target. Flat evaluate only — nested named functions get
 * __name-wrapped and throw in the browser.
 */
export async function annotateEl10Step(page: Page, stepKey: string): Promise<El10AnnotationResult> {
  const target = EL10_TARGETS[stepKey];
  if (!target) throw new Error(`section-3-elementor-10: unknown step "${stepKey}"`);
  if (stepKey === "grid") {
    // Draw a viewport-clamped union box around all visible widget tiles inside #elementor-panel
    // so validateDrawnAnnotationOnPage never rejects an overflowing #elementor-panel-elements-wrapper.
    return page.evaluate(() => {
      const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
      for (let i = 0; i < existing.length; i++) existing[i].remove();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const tiles = document.querySelectorAll(
        "#elementor-panel .elementor-element-wrapper, #elementor-panel [data-library-element-type], #elementor-panel [draggable='true']",
      );
      let left = Infinity;
      let top = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      let count = 0;
      for (let i = 0; i < tiles.length; i++) {
        const h = tiles[i] as HTMLElement;
        const st = window.getComputedStyle(h);
        if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) continue;
        const r = h.getBoundingClientRect();
        if (r.width < 28 || r.height < 28) continue;
        if (r.bottom <= 48 || r.top >= vh - 16 || r.right <= 4 || r.left >= vw - 4) continue;
        const cTop = Math.max(48, Math.round(r.top));
        const cBot = Math.min(vh - 12, Math.round(r.bottom));
        if (cBot - cTop < 24) continue;
        count++;
        if (r.left < left) left = Math.max(4, Math.round(r.left));
        if (cTop < top) top = cTop;
        if (r.right > right) right = Math.min(vw - 4, Math.round(r.right));
        if (cBot > bottom) bottom = cBot;
      }
      if (count === 0 || right <= left + 20 || bottom <= top + 20) {
        return { count: 0, labels: [] };
      }
      const box = document.createElement("div");
      box.className = "guidebook-annotation-box";
      box.setAttribute(
        "style",
        "position:fixed;" +
          "top:" + (top - 2) + "px;" +
          "left:" + (left - 2) + "px;" +
          "width:" + (right - left + 4) + "px;" +
          "height:" + (bottom - top + 4) + "px;" +
          "border:2.5px solid #e11d48;border-radius:6px;" +
          "background-color:rgba(225, 29, 72, 0.08);" +
          "box-shadow:0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25);" +
          "pointer-events:none;z-index:999999;",
      );
      document.body.appendChild(box);
      const cy = Math.round((top + bottom) / 2);
      const ax = Math.min(vw - 104, Math.round(right - 2));
      const ay = Math.max(40, Math.min(cy - 14, vh - 36));
      const arrow =
        '<svg xmlns="http://www.w3.org/2000/svg" class="guidebook-annotation-badge" style="position:fixed;overflow:visible;pointer-events:none;z-index:1000000;' +
        "left:" + ax + "px;top:" + ay + 'px;width:100px;height:28px;">' +
        '<line x1="98" y1="14" x2="22" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>' +
        '<line x1="98" y1="14" x2="22" y2="14" stroke="#e11d48" stroke-width="4" stroke-linecap="round"/>' +
        '<path d="M4,14 L22,5 L22,23 Z" fill="#e11d48" stroke="#ffffff" stroke-width="2"/></svg>';
      document.body.insertAdjacentHTML("beforeend", arrow);
      return { count: 1, labels: ["Widget Grid"] };
    });
  }
  return page.evaluate(
    ({ selectors, texts, labels, nonEmptyText }) => {
      const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
      for (let i = 0; i < existing.length; i++) existing[i].remove();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const drawn: string[] = [];
      const drawnRects: Array<{ left: number; top: number; right: number; bottom: number }> = [];
      for (let s = 0; s < selectors.length; s++) {
        const els = document.querySelectorAll(selectors[s]);
        let el: HTMLElement | null = null;
        for (let e = 0; e < els.length && !el; e++) {
          const h = els[e] as HTMLElement;
          const style = window.getComputedStyle(h);
          if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
          const r = h.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const want = texts[s];
          if (want && (h.innerText || "").indexOf(want) === -1) continue;
          if (nonEmptyText && (h.innerText || "").trim().length === 0) continue;
          // Skip broad fallbacks when a precise box is already drawn inside
          // them (e.g. panel wrapper after the Heading tile).
          let coversDrawn = false;
          for (let d = 0; d < drawnRects.length && !coversDrawn; d++) {
            const dr = drawnRects[d];
            const dx = (dr.left + dr.right) / 2;
            const dy = (dr.top + dr.bottom) / 2;
            if (dx >= r.left && dx <= r.right && dy >= r.top && dy <= r.bottom) coversDrawn = true;
          }
          if (coversDrawn) continue;
          el = h;
        }
        if (!el) continue;
        const r = el.getBoundingClientRect();
        const box = document.createElement("div");
        box.className = "guidebook-annotation-box";
        box.setAttribute(
          "style",
          "position:fixed;" +
            "top:" + Math.round(r.top - 2) + "px;" +
            "left:" + Math.round(r.left - 2) + "px;" +
            "width:" + Math.round(r.width + 4) + "px;" +
            "height:" + Math.round(r.height + 4) + "px;" +
            "border:2.5px solid #e11d48;border-radius:6px;" +
            "background-color:rgba(225, 29, 72, 0.08);" +
            "box-shadow:0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25);" +
            "pointer-events:none;z-index:999999;",
        );
        document.body.appendChild(box);
        // Straight pointer arrow, no numbered badge (see section-3-entry.ts).
        {
          const ac = "#e11d48";
          const cy = Math.round((r.top + r.bottom) / 2);
          const cx = Math.round((r.left + r.right) / 2);
          const open = '<svg xmlns="http://www.w3.org/2000/svg" class="guidebook-annotation-badge" style="position:fixed;overflow:visible;pointer-events:none;z-index:1000000;';
          const close = "</svg>";
          let arrow = "";
          if (r.right + 104 <= vw - 4) {
            const ax = Math.round(r.right - 2);
            const ay = Math.max(4, Math.min(cy - 14, vh - 32));
            arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:100px;height:28px;">'
              + '<line x1="98" y1="14" x2="22" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
              + '<line x1="98" y1="14" x2="22" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
              + '<path d="M4,14 L22,5 L22,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
          } else if (r.left - 104 >= 4) {
            const ax = Math.round(r.left - 98);
            const ay = Math.max(4, Math.min(cy - 14, vh - 32));
            arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:100px;height:28px;">'
              + '<line x1="2" y1="14" x2="78" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
              + '<line x1="2" y1="14" x2="78" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
              + '<path d="M96,14 L78,5 L78,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
          } else if (r.bottom + 104 <= vh - 4) {
            const ax = Math.max(4, Math.min(cx - 14, vw - 32));
            const ay = Math.round(r.bottom - 2);
            arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:28px;height:100px;">'
              + '<line x1="14" y1="98" x2="14" y2="22" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
              + '<line x1="14" y1="98" x2="14" y2="22" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
              + '<path d="M14,4 L5,22 L23,22 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
          } else if (r.top - 104 >= 4) {
            const ax = Math.max(4, Math.min(cx - 14, vw - 32));
            const ay = Math.round(r.top - 98);
            arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:28px;height:100px;">'
              + '<line x1="14" y1="2" x2="14" y2="78" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
              + '<line x1="14" y1="2" x2="14" y2="78" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
              + '<path d="M14,96 L5,78 L23,78 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
          }
          if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
        }
        drawn.push(labels[Math.min(s, labels.length - 1)]);
        drawnRects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
      }
      return { count: drawn.length, labels: drawn };
    },
    { selectors: target.selectors, texts: target.texts, labels: target.labels, nonEmptyText: false },
  );
}

/**
 * Widget panel capture: viewport PNG with PII masking + retry fallback.
 */
export async function captureEl10Screenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
  // Editor pages are heavy on cold load: generous timeouts, then a settled retry.
  const attempts = [15000, 10000, 8000];
  for (let i = 0; i < attempts.length; i++) {
    try {
      return await page.screenshot({
        type: "png",
        fullPage: false,
        animations: "disabled",
        ...(mask && mask.length > 0 ? { mask, maskColor: "#64748b" } : {}),
        timeout: attempts[i],
      });
    } catch {
      await page.waitForTimeout(1000).catch(() => undefined);
    }
  }
  process.stdout.write(`[section-3-elementor-10:capture] all capture attempts failed\n`);
  return null;
}

export interface El10RenderArgs {
  domain: string;
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

/**
 * Renders the widget panel as ### subsections (numbering left to the
 * guidebook sanitizer — no hardcoded ## to collide).
 */
export function renderWidgetsPanel(args: El10RenderArgs): string {
  const { steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 5. Widget Panel (Left Sidebar)\n\n`;
  md += `Use the left panel to find any content block fast, then drag it onto the canvas.\n\n`;
  // Figure numbers continue the previous section (el1 ended at 4.3).
  const keys = ["search", "grid"];
  const labels = ["5.1", "5.2"];
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el10-${keys[i]}`);
    const label = step?.step.labels?.join(" + ") || keys[i];
    md += `### ${labels[i]} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, labels[i]) || missingNote;
  }
  return md;
}

export const el10Section: SectionModule = {
  guideTitle: "5. Widget Panel (Left Sidebar)",
  tocLine: `- [5. Widget Panel (Left Sidebar)](#5-widget-panel-left-sidebar)`,
  planFilter: (steps) => steps.filter((st) => st.id === "el10-search" || st.id === "el10-grid"),
  takes: [{ key: "steps", slot: "el10", match: (s) => isEl10Step(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderWidgetsPanel({
      domain: ctx.domain,
      steps: taken.steps,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  id: "section-3-elementor-10", 
  title: "Widget Panel",
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildEl10Steps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isEl10Step(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isEl10Step(s.step));
  },
};

// ---------------------------------------------------------------------------
// CLI: `capture-section widgets`. Runs ONLY this section: one browser, one editor
// page load, then prepare → annotate → capture → restore per step. No login
// when a saved session exists (WP_STORAGE_STATE, default .cache/), no other
// sections, no synthesis. Usage:
//   npx tsx lib/sections/section-3-elementor-10.ts widgets [editor-url]
// Env: WP_URL, WP_USER, WP_PASS (first run only), WP_STORAGE_STATE,
//      EL10_EDITOR_URL, EL10_OUT_DIR (default docs/screenshots/section-3-elementor-10).
// ---------------------------------------------------------------------------

const EL10_STEP_KEYS = [
  "tabs",
  "globals",
  "search",
  "grid",
];

async function captureSectionEl10(): Promise<void> {
  const started = Date.now();
  const since = (t: number): string => `${Date.now() - t}ms`;
  const { chromium } = await import("playwright");
  const fs = await import("node:fs");
  const path = await import("node:path");
  const outDir = process.env.EL10_OUT_DIR || "docs/screenshots/section-3-elementor-10";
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
  const editorUrl =
    process.argv[3] ||
    process.env.EL10_EDITOR_URL ||
    `${siteUrl}/wp-admin/post.php?post=287&action=elementor`;
  const tLoad = Date.now();
  await page.goto(editorUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
  await waitForEl1Stable(page);
  console.log(`stage page-load: ok (${since(tLoad)})`);
  const { steps } = buildEl10Steps(1);
  const byKey = new Map(steps.map((s) => [s.id.replace("el10-", ""), s]));
  for (let i = 0; i < EL10_STEP_KEYS.length; i++) {
    const key = EL10_STEP_KEYS[i];
    const step = byKey.get(key);
    const label = (step?.labels || []).join(" + ") || key;
    const tStep = Date.now();
    try {
      await prepareEl10Step(page, key);
      const ann = await annotateEl10Step(page, key);
      if (ann.count === 0) {
        try {
          await restoreEl10Step(page, key);
        } catch {
          // Restore best-effort on the skipped path; state stays neutral.
        }
        console.log(`step ${i + 1} ${label}: skipped (target not found) (${since(tStep)})`);
        continue;
      }
      const shot = await captureEl10Screenshot(page);
      if (!shot) throw new Error("capture returned no buffer");
      const file = path.join(outDir, `step-${i + 1}-${key}.png`);
      fs.writeFileSync(file, shot);
      await restoreEl10Step(page, key);
      console.log(`step ${i + 1} ${label}: ok (${since(tStep)})`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.log(`step ${i + 1} ${label}: failed (${detail}) (${since(tStep)})`);
    }
  }
  await browser.close();
  console.log(`total: ${since(started)}`);
}

const invokedAsCaptureSectionEl10 =
  typeof process.argv[1] === "string" && process.argv[1].endsWith("section-3-elementor-10.ts");
if (invokedAsCaptureSectionEl10) {
  const sectionArg = process.argv[2];
  if (sectionArg !== "widgets") {
    console.error("Usage: npx tsx lib/sections/section-3-elementor-10.ts widgets [editor-url]");
    process.exit(2);
  }
  captureSectionEl10().catch((error) => {
    console.error(`capture-section widgets failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
