import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";

/**
 * Section 3 Elementor 9 — Revision history and undo
 * (section-3-elementor-9.ts). Three figures follow one human flow: open
 * History, read the Actions tab, then look at the Revisions tab before
 * choosing it. Nothing here steps back, restores, or saves anything.
 *
 * Field check 2026-10-18 (gx, Elementor v4):
 * - History is an exclusive LEFT-panel mode, not a right drawer. The top-bar
 *   button is 34x34 with aria-label "History" and highlights while open.
 * - The panel title is "History"; the Actions/Revisions tabs are
 *   button.elementor-panel-navigation-tab at x=0..300, y=96..131.
 * - History does NOT close when the History button is clicked again, and
 *   Escape does not close it. Clicking the top-bar "Add Element" button
 *   switches the left panel back to Elements — that is the restore.
 * - Actions is empty ("No History Yet") until the current editing session
 *   makes a change; Revisions contains saved versions. This tour never
 *   clicks a revision row or Apply/Discard.
 */

export const EL9_SECTION_TITLE = "14. Revision History and Undo";

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

export function isEl9Step(step: PlanStep): boolean {
  if (step.id.startsWith("el9-")) return true;
  const h = identityHaystack(step);
  if (/wp-login|visit site|view site|live public website|edit\.php|upload\.php|nav-menus|editor overview|el1-|el2-|el3-|el4-|el5-|el6-|el7-|el8-|el10-|el11-/i.test(h)) return false;
  return /revision|history|undo|actions tab/i.test(`${step.title} ${step.sectionTitle}`);
}

function el9Step(id: string, stepNumber: number, title: string, instruction: string, action: PlanStep["action"],
  highlightSelectors: string[], labels: string[], calloutNote: string): PlanStep {
  return {
    id: `el9-${id}`, stepNumber, sectionTitle: EL9_SECTION_TITLE, title, instruction,
    urlPath: "post.php?post=24&action=elementor", action,
    highlightSelectors, labels,
    figureCaption: `Figure ${stepNumber} — ${title}`, calloutNote,
  };
}

export const buildEl9Steps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps = [
    el9Step("open-history", i++, "History Button", "Click the History button [History Panel] in the top bar to open the edit log. It highlights while the panel is open.",
      "click", ['header button[aria-label="History"]'], ["History Panel"], "The History panel lists this session's actions and older revisions."),
    el9Step("actions-tab", i++, "Actions Tab", "Read the Actions tab [Actions Tab]. It lists the changes made in this editing session, newest first; a fresh editor shows \"No History Yet.\" Click an older action only if you intend to restore that state.",
      "screenshot", ["button.elementor-panel-navigation-tab"], ["Actions Tab"], "Actions is for stepping back; Revisions is for older saved versions."),
    el9Step("revisions-tab", i++, "Revisions Tab", "Click Revisions [Revisions Tab] to browse saved versions from earlier edits. To restore one, click the revision, review the changes, then click Apply. Discard closes the comparison without restoring anything.",
      "click", ["button.elementor-panel-navigation-tab"], ["Revisions Tab"], "Selecting a revision previews it; only Apply changes the page."),
  ];
  return { steps, nextIndex: i };
};

export async function waitForEl9Stable(page: Page): Promise<void> {
  try {
    // Wait for edit mode plus real canvas elements (the editor never wraps
    // elements in ".elementor-element-wrapper"; see el6/el7 field notes).
    await page.waitForFunction(
      () => {
        const f = document.querySelector("#elementor-preview-iframe") as HTMLIFrameElement | null;
        const d = f ? f.contentDocument : null;
        if (!d) return false;
        return !!d.querySelector(".elementor-edit-mode") && d.querySelectorAll(".elementor-element").length > 5;
      },
      { timeout: 20000 },
    ).catch(() => undefined);
    await page.waitForTimeout(400);
  } catch {
    // Non-fatal.
  }
}

interface El9Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface El9PanelState {
  open: boolean;
  title: string;
  actions: boolean;
  revisions: boolean;
  activeTab: string | null;
}

/** Read the left panel's current mode and tab state. */
async function el9PanelState(page: Page): Promise<El9PanelState> {
  return page.evaluate(() => {
    const title = (document.querySelector("#elementor-panel-header-title") as HTMLElement | null)?.innerText?.trim() || "";
    const tabs = document.querySelectorAll("button.elementor-panel-navigation-tab");
    let actions = false;
    let revisions = false;
    let activeTab: string | null = null;
    for (let i = 0; i < tabs.length; i++) {
      const el = tabs[i] as HTMLElement;
      const cs = window.getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) continue;
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) continue;
      const text = (el.innerText || "").replace(/\s+/g, " ").trim();
      if (/^actions$/i.test(text)) actions = true;
      if (/^revisions$/i.test(text)) revisions = true;
      if (el.classList.contains("elementor-active")) activeTab = text;
    }
    return { open: title === "History" && actions && revisions, title, actions, revisions, activeTab };
  }).catch(() => ({ open: false, title: "", actions: false, revisions: false, activeTab: null }));
}

async function el9ClearTargets(page: Page): Promise<void> {
  await page.evaluate(() => {
    const stale = document.querySelectorAll("[data-el9-target]");
    for (let i = 0; i < stale.length; i++) stale[i].removeAttribute("data-el9-target");
  }).catch(() => undefined);
}

async function el9ClearAnnotations(page: Page): Promise<void> {
  await page.evaluate(() => {
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();
  }).catch(() => undefined);
}

/** Move off any top-bar control so hover tooltips do not bake into the shot. */
async function el9ParkMouse(page: Page): Promise<void> {
  await page.mouse.move(1050, 24).catch(() => undefined);
  await page.waitForTimeout(500);
}

/** Leave History by switching the left panel back to Elements. */
async function el9CloseHistory(page: Page): Promise<boolean> {
  const state = await el9PanelState(page);
  if (!state.open) return true;
  const add = page.locator('header button[aria-label="Add Element"]').first();
  if (!(await add.isVisible().catch(() => false))) {
    process.stdout.write(`[section-3-elementor-9] Add Element button not found; cannot leave the History panel\n`);
    return false;
  }
  await add.click({ timeout: 5000 }).catch(() => undefined);
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(150);
    const next = await el9PanelState(page);
    if (!next.open) {
      await el9ParkMouse(page);
      return true;
    }
  }
  process.stdout.write(`[section-3-elementor-9] History panel still open after clicking Add Element\n`);
  return false;
}

/** Open History and make Actions the active tab (without touching a revision). */
async function el9OpenHistory(page: Page): Promise<boolean> {
  if (!(await el9CloseHistory(page))) return false;
  const history = page.locator('header button[aria-label="History"]').first();
  if (!(await history.isVisible().catch(() => false))) {
    process.stdout.write(`[section-3-elementor-9] History button not found\n`);
    return false;
  }
  await history.click({ timeout: 5000 }).catch(() => undefined);
  let state = await el9PanelState(page);
  for (let i = 0; i < 12 && !state.open; i++) {
    await page.waitForTimeout(150);
    state = await el9PanelState(page);
  }
  if (!state.open) {
    process.stdout.write(`[section-3-elementor-9] History panel did not open\n`);
    return false;
  }
  if (!/^actions$/i.test(state.activeTab || "")) {
    const actions = page.locator("button.elementor-panel-navigation-tab").filter({ hasText: /^Actions$/i }).first();
    if (await actions.count()) {
      await actions.click({ timeout: 4000 }).catch(() => undefined);
      await page.waitForTimeout(300);
      state = await el9PanelState(page);
    }
  }
  if (!/^actions$/i.test(state.activeTab || "")) {
    process.stdout.write(`[section-3-elementor-9] Actions tab is not active (active: ${state.activeTab || "none"})\n`);
    return false;
  }
  // The History button keeps a native tooltip open while hovered; park the
  // pointer before capture so the shot shows only the panel and figures.
  await el9ParkMouse(page);
  return true;
}

async function el9TagHistory(page: Page, tag: string): Promise<boolean> {
  return page.evaluate((t: string) => {
    const el = document.querySelector('header button[aria-label="History"]') as HTMLElement | null;
    if (!el) return false;
    const cs = window.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 5 || r.height < 5) return false;
    el.setAttribute("data-el9-target", t);
    return true;
  }, tag).catch(() => false);
}

async function el9TagTab(page: Page, tag: string, want: "Actions" | "Revisions"): Promise<boolean> {
  return page.evaluate(({ t, w }: { t: string; w: string }) => {
    const tabs = document.querySelectorAll("button.elementor-panel-navigation-tab");
    for (let i = 0; i < tabs.length; i++) {
      const el = tabs[i] as HTMLElement;
      const text = (el.innerText || "").replace(/\s+/g, " ").trim();
      if (text.toLowerCase() !== w.toLowerCase()) continue;
      const cs = window.getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) continue;
      el.setAttribute("data-el9-target", t);
      return true;
    }
    return false;
  }, { t: tag, w: want }).catch(() => false);
}

export async function prepareEl9Step(page: Page, stepKey: string): Promise<void> {
  await waitForEl9Stable(page);
  await el9ParkMouse(page);
  await el9ClearTargets(page);

  if (stepKey === "open-history") {
    if (!(await el9CloseHistory(page))) {
      process.stdout.write(`[section-3-elementor-9:prepare:${stepKey}] History panel could not be closed\n`);
      return;
    }
    const tagged = await el9TagHistory(page, stepKey);
    if (!tagged) {
      process.stdout.write(`[section-3-elementor-9:prepare:${stepKey}] History button not found\n`);
      return;
    }
    const state = await el9PanelState(page);
    if (state.open) {
      await el9ClearTargets(page);
      process.stdout.write(`[section-3-elementor-9:prepare:${stepKey}] History panel is open; not capturing a pre-click button\n`);
      return;
    }
    process.stdout.write(`[section-3-elementor-9:prepare:${stepKey}] tagged History button, panel closed\n`);
    return;
  }

  if (stepKey === "actions-tab") {
    if (!(await el9OpenHistory(page))) {
      process.stdout.write(`[section-3-elementor-9:prepare:${stepKey}] History panel did not open cleanly\n`);
      return;
    }
    const tagged = await el9TagTab(page, stepKey, "Actions");
    if (!tagged) {
      process.stdout.write(`[section-3-elementor-9:prepare:${stepKey}] Actions tab not found\n`);
      return;
    }
    const state = await el9PanelState(page);
    if (!/^actions$/i.test(state.activeTab || "")) {
      await el9ClearTargets(page);
      process.stdout.write(`[section-3-elementor-9:prepare:${stepKey}] Actions tab is not active (active: ${state.activeTab || "none"})\n`);
      return;
    }
    process.stdout.write(`[section-3-elementor-9:prepare:${stepKey}] History open, tagged Actions tab (active)\n`);
    return;
  }

  if (stepKey === "revisions-tab") {
    if (!(await el9OpenHistory(page))) {
      process.stdout.write(`[section-3-elementor-9:prepare:${stepKey}] History panel did not open cleanly\n`);
      return;
    }
    const tagged = await el9TagTab(page, stepKey, "Revisions");
    if (!tagged) {
      process.stdout.write(`[section-3-elementor-9:prepare:${stepKey}] Revisions tab not found\n`);
      return;
    }
    const state = await el9PanelState(page);
    if (!/^actions$/i.test(state.activeTab || "")) {
      await el9ClearTargets(page);
      process.stdout.write(`[section-3-elementor-9:prepare:${stepKey}] Actions is not active; not capturing a pre-click Revisions tab (active: ${state.activeTab || "none"})\n`);
      return;
    }
    process.stdout.write(`[section-3-elementor-9:prepare:${stepKey}] History open, tagged Revisions tab (Actions active, pre-click)\n`);
    return;
  }

  throw new Error(`section-3-elementor-9: unknown step "${stepKey}"`);
}

/** Switch the left panel back to Elements; never restores a revision. */
export async function restoreEl9Step(page: Page, stepKey: string): Promise<void> {
  try {
    const closed = await el9CloseHistory(page);
    if (!closed) {
      process.stdout.write(`[section-3-elementor-9:restore:${stepKey}] History panel still open after Add Element\n`);
    }
    await el9ClearTargets(page);
    await el9ClearAnnotations(page);
  } catch {
    // Non-fatal; the next prepare closes History before tagging.
  }
}

export interface El9AnnotationResult {
  count: number;
  labels: string[];
}

async function el9Measure(page: Page, stepKey: string): Promise<El9Box | null> {
  return page.evaluate((key: string) => {
    let el = document.querySelector('[data-el9-target="' + key + '"]') as HTMLElement | null;
    if (!el && key === "open-history") {
      el = document.querySelector('header button[aria-label="History"]') as HTMLElement | null;
    }
    if (!el && (key === "actions-tab" || key === "revisions-tab")) {
      const want = key === "actions-tab" ? "Actions" : "Revisions";
      const tabs = document.querySelectorAll("button.elementor-panel-navigation-tab");
      for (let i = 0; i < tabs.length; i++) {
        const cand = tabs[i] as HTMLElement;
        const text = (cand.innerText || "").replace(/\s+/g, " ").trim();
        if (text.toLowerCase() !== want.toLowerCase()) continue;
        el = cand;
        break;
      }
    }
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

export async function annotateEl9Step(page: Page, stepKey: string): Promise<El9AnnotationResult> {
  const labels: Record<string, string> = {
    "open-history": "History Panel",
    "actions-tab": "Actions Tab",
    "revisions-tab": "Revisions Tab",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-3-elementor-9: unknown step "${stepKey}"`);
  await el9ClearAnnotations(page);
  const hit = await el9Measure(page, stepKey);
  if (!hit) {
    process.stdout.write(`[section-3-elementor-9:annotate:${stepKey}] target stamp missing or hidden\n`);
    return { count: 0, labels: [] };
  }
  const vp = page.viewportSize();
  const vw = vp?.width ?? 1440;
  const vh = vp?.height ?? 1000;
  if (hit.x >= vw || hit.y >= vh || hit.x + hit.width <= 0 || hit.y + hit.height <= 0) {
    process.stdout.write(`[section-3-elementor-9:annotate:${stepKey}] target is off-screen\n`);
    return { count: 0, labels: [] };
  }

  // The History button and Revisions tab get a pointer on their right
  // (pointing left). Actions gets a short pointer under its left-center so it
  // clears the empty-state illustration and text and never covers Revisions.
  const vertical = stepKey === "actions-tab";
  const aw = vertical ? 28 : 100;
  const ah = vertical ? 52 : 28;
  const ax = vertical
    ? Math.max(4, Math.min(hit.x + Math.min(52, hit.width / 2), vw - aw - 4))
    : Math.max(4, Math.min(hit.x + hit.width + 10, vw - aw - 4));
  const ay = vertical
    ? Math.max(4, Math.min(hit.y + hit.height + 10, vh - ah - 4))
    : Math.max(4, Math.min(hit.y + hit.height / 2 - 14, vh - ah - 4));

  const boxLeft = Math.max(0, hit.x - 2);
  const boxTop = Math.max(0, hit.y - 2);
  const boxRight = Math.min(vw, hit.x + hit.width + 2);
  const boxBottom = Math.min(vh, hit.y + hit.height + 2);
  const full = { left: boxLeft, top: boxTop, width: boxRight - boxLeft, height: boxBottom - boxTop };
  await page.evaluate(({ b, a, verticalArrow }) => {
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();
    const boxEl = document.createElement("div");
    boxEl.className = "guidebook-annotation-box";
    boxEl.setAttribute("style", "position:fixed;top:" + Math.round(b.top) + "px;left:" + Math.round(b.left) + "px;width:" + Math.round(b.width) + "px;height:" + Math.round(b.height) + "px;border:2.5px solid #e11d48;border-radius:6px;background-color:rgba(225, 29, 72, 0.08);box-shadow:0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25);pointer-events:none;z-index:999999;");
    document.body.appendChild(boxEl);
    const ac = "#e11d48";
    const open = '<svg xmlns="http://www.w3.org/2000/svg" class="guidebook-annotation-badge" style="position:fixed;overflow:visible;pointer-events:none;z-index:1000000;';
    const close = "</svg>";
    const aw = Math.round(a.w);
    const ah = Math.round(a.h);
    const cx = aw / 2;
    const cy = ah / 2;
    let arrow = "";
    if (verticalArrow) {
      // Placed under the target, arrowhead up toward the box.
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + cx + '" y1="' + (ah - 2) + '" x2="' + cx + '" y2="22" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + cx + '" y1="' + (ah - 2) + '" x2="' + cx + '" y2="22" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M' + cx + ',4 L' + (cx - 9) + ',22 L' + (cx + 9) + ',22 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else {
      // Placed right of the target, arrowhead left toward the box.
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + (aw - 2) + '" y1="' + cy + '" x2="22" y2="' + cy + '" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + (aw - 2) + '" y1="' + cy + '" x2="22" y2="' + cy + '" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M4,' + cy + ' L22,' + (cy - 9) + ' L22,' + (cy + 9) + ' Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    }
    if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
  }, { b: full, a: { x: ax, y: ay, w: aw, h: ah }, verticalArrow: vertical });

  return { count: 1, labels: [label] };
}

export async function captureEl9Screenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
  const attempts = [15000, 10000, 8000];
  for (let i = 0; i < attempts.length; i++) {
    try {
      return await page.screenshot({
        type: "png", fullPage: false, animations: "disabled",
        ...(mask && mask.length > 0 ? { mask, maskColor: "#64748b" } : {}),
        timeout: attempts[i],
      });
    } catch {
      await page.waitForTimeout(1000).catch(() => undefined);
    }
  }
  return null;
}

export interface El9RenderArgs {
  domain: string;
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

export function renderHistorySection(args: El9RenderArgs): string {
  const { steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 14. Revision History and Undo\n\n`;
  md += `Every edit is reversible: step back through this session's actions or browse saved versions.\n\n`;
  const keys = ["open-history", "actions-tab", "revisions-tab"];
  const fallbackLabels = ["History Panel", "Actions Tab", "Revisions Tab"];
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el9-${keys[i]}`);
    const label = step?.step.labels?.join(" + ") || fallbackLabels[i];
    md += `### 14.${i + 1} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, `14.${i + 1}`) || missingNote;
  }
  return md;
}

export const el9Section: SectionModule = {
  id: "section-3-elementor-9",
  title: "Revision History and Undo",
  guideTitle: "14. Revision History and Undo",
  tocLine: `- [14. Revision History and Undo](#14-revision-history-and-undo)`,
  takes: [{ key: "steps", slot: "el9", match: (s) => isEl9Step(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderHistorySection({
      domain: ctx.domain,
      steps: taken.steps,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildEl9Steps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isEl9Step(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isEl9Step(s.step));
  },
};
