import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";

/**
 * Section 3 Elementor 2 — Structure Navigator (section-3-elementor-2.ts).
 *
 * Open the Structure panel, expand a Container row, select a widget from the
 * tree, close the panel. Mirrors section-3-elementor-1.ts: builders,
 * matchers, flat-evaluate annotation with fixed boxes, capture with PII
 * masking, render, section module. Selectors verified against the LIVE
 * gx.site editor v4 (header toggle [aria-label='Structure'], panel
 * #elementor-navigator, rows .elementor-navigator__element, row toggles
 * .elementor-navigator__element__list-toggle, widgets
 * .elementor-navigator__element-widget).
 */

export const EL2_SECTION_TITLE = "6. Navigator Panel";

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

/** Section membership: navigator steps only (id prefix wins, title fallback). */
export function isEl2Step(step: PlanStep): boolean {
  if (step.id.startsWith("el2-")) return true;
  const h = identityHaystack(step);
  if (/wp-login|visit site|view site|live public website|edit\.php|upload\.php|nav-menus|editor overview|el1-|el3-|el4-|el5-|el6-|el7-|el8-|el9-|el10-|el11-/i.test(h)) return false;
  return /structure panel|navigator|container row/i.test(`${step.title} ${step.sectionTitle}`);
}

function el2Step(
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
    id: `el2-${id}`,
    stepNumber,
    sectionTitle: EL2_SECTION_TITLE,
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

export const buildEl2Steps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps = [
    el2Step("open-structure", i++, "Open the Structure Panel", "When a page has many stacked sections, finding one on the canvas is hard. Click the Structure icon [Structure Panel] in the top bar. A tree list of every section and widget slides in — this is your map of the whole page.",
      "click", "header button[aria-label='Structure']",
      ["header button[aria-label='Structure']"], ["Structure Panel"], "The map of every section on the page."),
    el2Step("expand-container", i++, "Expand a Section Row", "Each row with a small arrow is a section holding widgets inside. Click the arrow on the first section row [Section Row] to open it and see the widgets nested inside.",
      "click", "#elementor-navigator .elementor-navigator__element__list-toggle",
      ["#elementor-navigator .elementor-navigator__element:not(.elementor-navigator__element-widget) > .elementor-navigator__item"], ["Section Row"], "Drill into sections without hunting on canvas."),
    el2Step("select-widget", i++, "Select a Widget from the Tree", "Click any widget name [Widget Row] in the tree. Two things happen at once: the canvas jumps straight to that widget, and the left panel shows its settings ready to edit. Use this for small or overlapping items you cannot click on the canvas.",
      "click", "#elementor-navigator .elementor-navigator__element-widget > .elementor-navigator__item",
      ["#elementor-navigator .elementor-navigator__element-widget > .elementor-navigator__item"], ["Widget Row"], "Selects nested items impossible to click on canvas."),
    el2Step("close-structure", i++, "Close the Structure Panel", "Done navigating? Click the Structure icon again [Close Panel]. The tree slides away and you get the full canvas back.",
      "click", "header button[aria-label='Structure']",
      ["header button[aria-label='Structure']"], ["Close Panel"], "Toggle closed when done navigating."),
  ];
  return { steps, nextIndex: i };
};

export async function waitForEl2Stable(page: Page): Promise<void> {
  const tag = "section-3-elementor-2:stability";
  await page.waitForFunction(
    () => document.querySelectorAll("#elementor-navigator, .elementor-navigator__element").length > 0
      || document.querySelectorAll(".elementor-element-wrapper").length > 5,
    { timeout: 20000 },
  ).catch(() => {
    process.stdout.write(`[${tag}] navigator/panel not ready in 20s, proceeding\n`);
  });
  await page.waitForTimeout(800);
}

/** Interactive setup: open panel / expand first row as the step needs. */
export async function prepareEl2Step(page: Page, stepKey: string): Promise<void> {
  await waitForEl2Stable(page);
  try {
    const panelOpen = async (): Promise<boolean> => {
      const nav = await page.$("#elementor-navigator");
      if (!nav) return false;
      const box = await nav.boundingBox().catch(() => null);
      return !!box && box.width > 10 && box.height > 10;
    };
    if (stepKey !== "close-structure" && !(await panelOpen())) {
      await page.locator("header button[aria-label='Structure']").first().click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(600);
    }
    if (stepKey !== "close-structure" && !(await panelOpen())) {
      // Fallback: legacy footer tool opens the same panel.
      await page.locator("#elementor-panel-footer-navigator").click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(600);
    }
    if (stepKey === "close-structure" && (await panelOpen())) {
      await page.locator("header button[aria-label='Structure']").first().click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(500);
    }
    // v4 DOM fingerprint: compact aria-labels + deduped class inventory so
    // the rows/toggles section fits the log (previous verbose version was
    // truncated by giant CSS class strings). Flat evaluate, plain loops only.
    const fingerprint = await page.evaluate(() => {
      const btns = document.querySelectorAll("header button");
      let header = "";
      for (let i = 0; i < btns.length && i < 40; i++) {
        if (i > 0) header += ",";
        header += (btns[i] as HTMLElement).getAttribute("aria-label") || "(none)";
      }
      const nav = document.querySelector("#elementor-navigator");
      let detail = "closed";
      if (nav) {
        const els = nav.querySelectorAll("[class*='navigator'], button, [role='treeitem'], [role='button']");
        const counts: { [k: string]: number } = {};
        for (let i = 0; i < els.length; i++) {
          const h = els[i] as HTMLElement;
          const r = h.getBoundingClientRect();
          const vis = (r.width > 0 && r.height > 0) ? "v" : "h";
          const aria = h.getAttribute("aria-label") || h.getAttribute("title") || "";
          const key = (h.tagName || "?").toLowerCase() + "|" + (h.getAttribute("class") || "(none)") + "|" + (aria ? ("aria=" + aria) : "") + ":" + vis;
          counts[key] = (counts[key] || 0) + 1;
        }
        const parts: string[] = [];
        for (const k in counts) parts.push(counts[k] + "x " + k);
        detail = "open n=" + els.length + " [" + parts.join(" ; ") + "]";
      }
      return "header=[" + header + "] | navigator=" + detail;
    }).catch(() => "fingerprint-failed");
    process.stdout.write(`[section-3-elementor-2:fingerprint:${stepKey}] ${String(fingerprint).slice(0, 3000)}\n`);
    // Shared expander: open a container row so widget rows become visible.
    // Idempotent — skips clicks when the tree is already expanded (toggles
    // flip state, so blind clicks would collapse what we want open).
    const visibleWidgetCount = (): Promise<number> => page.evaluate(() => {
      const nav = document.querySelector("#elementor-navigator");
      if (!nav) return -1;
      const widgets = nav.querySelectorAll(".elementor-navigator__element-widget");
      let n = 0;
      for (let i = 0; i < widgets.length; i++) {
        const r = (widgets[i] as HTMLElement).getBoundingClientRect();
        if (r.width > 0 && r.height > 0) n++;
      }
      return n;
    }).catch(() => -1);
    const clickFirstToggle = (): Promise<string> => page.evaluate(() => {
      const nav = document.querySelector("#elementor-navigator");
      if (!nav) return "no-panel";
      const rows = nav.querySelectorAll(".elementor-navigator__element");
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i] as HTMLElement;
        if (row.classList.contains("elementor-navigator__element-widget")) continue;
        const r = row.getBoundingClientRect();
        const cs = window.getComputedStyle(row);
        if (r.width === 0 || r.height === 0 || cs.display === "none" || cs.visibility === "hidden") continue;
        const toggle = row.querySelector(".elementor-navigator__element__list-toggle") as HTMLElement | null;
        if (!toggle) continue;
        (toggle as HTMLElement).click();
        return "clicked";
      }
      return "no-toggle";
    }).catch(() => "evaluate-failed" as const);
    const ensureTreeExpanded = async (): Promise<{ before: number; after: number }> => {
      const before = await visibleWidgetCount();
      let attempted = false;
      if (before <= 0) {
        attempted = true;
        // Primary: the panel's own Expand-all button opens every container
        // at once (per-row toggles need hover-revealed inner icons that a
        // div-level click never reaches).
        const expandAll = page.locator("#elementor-navigator button[aria-label='Expand all elements']").first();
        if (await expandAll.isVisible().catch(() => false)) {
          await expandAll.click({ timeout: 4000 }).catch(() => undefined);
          await page.waitForTimeout(800).catch(() => undefined);
        } else {
          await clickFirstToggle();
        }
      } else {
        process.stdout.write(`[section-3-elementor-2:ensure-expanded] already expanded (${before} widgets visible), skipping clicks\n`);
      }
      await page.waitForTimeout(600).catch(() => undefined);
      let after = await visibleWidgetCount();
      if (attempted && after <= before) {
        // Toggle may be hover-hidden: reveal it, then force-click via Playwright.
        const row = page.locator("#elementor-navigator .elementor-navigator__element:not(.elementor-navigator__element-widget)").first();
        await row.hover({ timeout: 3000 }).catch(() => undefined);
        await row.locator(".elementor-navigator__element__list-toggle").first().click({ force: true, timeout: 4000 }).catch(() => undefined);
        await page.waitForTimeout(600).catch(() => undefined);
        after = await visibleWidgetCount();
      }
      return { before, after };
    };
    if (stepKey === "expand-container" && (await panelOpen())) {
      // Expand the first section/Container row so its nested widgets are
      // visible in the figure. Fall back to the collapsed state (logged)
      // rather than failing the step.
      const { before, after } = await ensureTreeExpanded();
      process.stdout.write(`[section-3-elementor-2:prepare:expand-container] widgets ${before}→${after}${after > before ? " (expanded)" : " (still collapsed, annotating current state)"}\n`);
    }
    if (stepKey === "select-widget" && (await panelOpen())) {
      // The panel starts collapsed on every step (restore closes it), so the
      // tree must be expanded here first — otherwise no widget row exists to
      // click and the figure falls back to a Container row.
      const { before, after } = await ensureTreeExpanded();
      process.stdout.write(`[section-3-elementor-2:prepare:select-widget] tree ${before}→${after} widgets visible before selecting\n`);
      await page.waitForTimeout(300);
    }
    if (stepKey === "select-widget" && (await panelOpen())) {
      const row = page.locator("#elementor-navigator .elementor-navigator__element-widget > .elementor-navigator__item").first();
      await row.click({ force: true, timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(400);
      const dataId = await page.evaluate(() => {
        const frame = document.querySelector("#elementor-preview-iframe") as HTMLIFrameElement | null;
        const doc = frame?.contentDocument;
        if (!doc) return null;
        const els = doc.querySelectorAll("[class*='-active']");
        for (let i = 0; i < els.length; i++) {
          const h = els[i] as HTMLElement;
          if (h.hasAttribute("data-id")) return h.getAttribute("data-id");
        }
        return null;
      }).catch(() => null);
      if (dataId) selectedByPage.set(page, dataId);
    }
  } catch (error) {
    // Logged, not silent: annotation downstream records actual visibility.
    const detail = error instanceof Error ? error.message : String(error);
    process.stdout.write(`[section-3-elementor-2:prepare:${stepKey}] setup failed (${detail}), annotating current state\n`);
  }
}

/** data-id of the canvas element our select-widget step selected, per page.
 * WeakMap so concurrent scans never cross-talk. */
const selectedByPage = new WeakMap<object, string>();

/** Restore neutral state: panel closed (verified) + our selection cleared (verified). */
export async function restoreEl2Step(page: Page, stepKey: string): Promise<void> {
  const tag = `section-3-elementor-2:restore:${stepKey}`;
  try {
    const open = await page.$("#elementor-navigator");
    if (open && (await open.isVisible().catch(() => false))) {
      await page.click("header button[aria-label='Structure']");
      await page.waitForTimeout(300);
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`${tag}: panel close failed (${detail})`);
  }
  const dataId = selectedByPage.get(page);
  if (!dataId) return;
  await page.keyboard.press("Escape").catch(() => {
    process.stdout.write(`[${tag}] Escape keypress failed, verifying state anyway\n`);
  });
  await page.waitForTimeout(300);
  const stillActive = await page.evaluate((id) => {
    const frame = document.querySelector("#elementor-preview-iframe") as HTMLIFrameElement | null;
    const doc = frame?.contentDocument;
    if (!doc) return null;
    const el = doc.querySelector(`[data-id="${id}"]`);
    if (!el) return false;
    return (el.className || "").toString().indexOf("-active") !== -1;
  }, dataId).catch(() => null);
  if (stillActive === null) {
    throw new Error(`${tag}: could not verify deselect (Widget Row)`);
  }
  if (stillActive) {
    // Last resort: focus neutral panel chrome, then re-check.
    const header = await page.$("#elementor-navigator__header").catch(() => null);
    if (header) {
      await header.click({ force: true }).catch(() => {
        process.stdout.write(`[${tag}] neutral-focus click failed, re-checking anyway\n`);
      });
    }
    await page.waitForTimeout(300);
    const again = await page.evaluate((id) => {
      const frame = document.querySelector("#elementor-preview-iframe") as HTMLIFrameElement | null;
      const doc = frame?.contentDocument;
      if (!doc) return null;
      const el = doc.querySelector(`[data-id="${id}"]`);
      if (!el) return false;
      return (el.className || "").toString().indexOf("-active") !== -1;
    }, dataId).catch(() => null);
    if (again !== false) {
      throw new Error(`${tag}: element still selected after deselect (Widget Row)`);
    }
  }
  selectedByPage.delete(page);
}

export interface El2AnnotationResult {
  count: number;
  labels: string[];
}

const EL2_TARGETS: Record<string, { selectors: string[]; texts: Array<string | null>; labels: string[]; inPanel: boolean }> = {
  "open-structure": { selectors: ["header button[aria-label='Structure']"], texts: [null], labels: ["Structure Panel"], inPanel: false },
  "expand-container": { selectors: ["#elementor-navigator .elementor-navigator__element-container:not(.elementor-navigator__element-widget) > .elementor-navigator__item", "#elementor-navigator .elementor-navigator__element:not(.elementor-navigator__element-widget) > .elementor-navigator__item", "#elementor-navigator .elementor-navigator__element:not(.elementor-navigator__element-widget)"], texts: [null, null, null], labels: ["Section Row"], inPanel: true },
  "select-widget": { selectors: ["#elementor-navigator .elementor-navigator__element-widget > .elementor-navigator__item", "#elementor-navigator .elementor-navigator__element-widget", "#elementor-navigator .elementor-navigator__element"], texts: [null, null, null], labels: ["Widget Row"], inPanel: true },
  "close-structure": { selectors: ["header button[aria-label='Structure']"], texts: [null], labels: ["Close Panel"], inPanel: false },
};

export async function annotateEl2Step(page: Page, stepKey: string): Promise<El2AnnotationResult> {
  const target = EL2_TARGETS[stepKey];
  if (!target) throw new Error(`section-3-elementor-2: unknown step "${stepKey}"`);
  return page.evaluate(
    ({ selectors, texts, labels, inPanel, key, want }) => {
      const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
      for (let i = 0; i < existing.length; i++) existing[i].remove();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const drawn: string[] = [];
      // Single most-precise box only: collect the smallest visible match
      // across all selectors (a broad wrapper must never add a second box
      // around the precise row — that rendered "Section Row + Section Row").
      let best: { el: HTMLElement; left: number; top: number; width: number; height: number; right: number; bottom: number; area: number; s: number } | null = null;
      for (let s = 0; s < selectors.length; s++) {
        const els = document.querySelectorAll(selectors[s]);
        for (let e = 0; e < els.length; e++) {
          const h = els[e] as HTMLElement;
          const style = window.getComputedStyle(h);
          if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
          const r = h.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const wantText = texts[s];
          if (wantText && (h.innerText || "").indexOf(wantText) === -1) continue;
          // Panel steps must resolve inside the Navigator panel.
          if (inPanel && !h.closest("#elementor-navigator")) continue;
          const area = r.width * r.height;
          if (!best || area < best.area) {
            best = { el: h, left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom, area, s };
          }
        }
      }
      if (best) {
        const el = best.el;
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
        drawn.push(labels[Math.min(best.s, labels.length - 1)]);
      }
      if (drawn.length === 0) {
        throw new Error(
          `section-3-elementor-2:${key}: no "${want}" target found${inPanel ? " inside #elementor-navigator" : ""} — reported, never silent`,
        );
      }
      return { count: drawn.length, labels: drawn };
    },
    { selectors: target.selectors, texts: target.texts, labels: target.labels, inPanel: target.inPanel, key: stepKey, want: target.labels[0] },
  );
}

export async function captureEl2Screenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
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
  process.stdout.write(`[section-3-elementor-2:capture] all capture attempts failed\n`);
  return null;
}

export interface El2RenderArgs {
  domain: string;
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

export function renderNavigatorSection(args: El2RenderArgs): string {
  const { steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 6. Navigator Panel\n\n`;
  md += `Lost inside nested containers? The Structure panel is the map of the whole page.\n\n`;
  const keys = ["open-structure", "expand-container", "select-widget", "close-structure"];
  // Noun captions (things, not actions) continuing previous-section numbering.
  const captions = ["Structure Panel", "Expanded Section Row", "Selected Widget Row", "Closed Structure Panel"];
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el2-${keys[i]}`);
    const label = step?.step.labels?.join(" + ") || keys[i];
    md += `### 6.${i + 1} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, captions[i], `6.${i + 1}`) || missingNote;
  }
  return md;
}

export const el2Section: SectionModule = {
  id: "section-3-elementor-2",
  title: "Structure Navigator",
  guideTitle: "6. Navigator Panel",
  tocLine: `- [6. Navigator Panel](#6-navigator-panel)`,
  takes: [{ key: "steps", slot: "el2", match: (s) => isEl2Step(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderNavigatorSection({
      domain: ctx.domain,
      steps: taken.steps,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildEl2Steps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isEl2Step(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isEl2Step(s.step));
  },
};
