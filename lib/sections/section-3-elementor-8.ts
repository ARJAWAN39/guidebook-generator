import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";
import { closeFloatingStructurePanel, dismissBlockingModals, ensureEditorBootedFast } from "./editor-recovery";

/**
 * Section 3 Elementor 8 — Save, Update, and Publish
 * (section-3-elementor-8.ts). Three figures follow one human flow: read the
 * main button, open the save menu, then look at Save Draft before choosing
 * it. Each figure boxes the element the reader must click (or read), and
 * nothing in this chapter saves or publishes anything.
 *
 * Field check 2026-10-18 (gx, Elementor v4 MUI top bar):
 * - The main button says "Publish" or "Update"; never assume its color —
 *   this site's primary is pink, not green.
 * - The Save Options control is a 40x48 button with aria-label
 *   "Save Options" directly right of the main button.
 * - Clicking it opens a role=menu popover with Save Draft, Save as Template,
 *   View Page, and View as Markdown. Escape closes it.
 */

export const EL8_SECTION_TITLE = "13. Save, Update, and Publish";

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

export function isEl8Step(step: PlanStep): boolean {
  if (step.id.startsWith("el8-")) return true;
  const h = identityHaystack(step);
  if (/wp-login|visit site|view site|live public website|edit\.php|upload\.php|nav-menus|editor overview|el1-|el2-|el3-|el4-|el5-|el6-|el7-|el9-|el10-|el11-/i.test(h)) return false;
  return /publish.*state|save.*draft|save options|safe exit|discard.*change/i.test(`${step.title} ${step.sectionTitle}`);
}

function el8Step(id: string, stepNumber: number, title: string, instruction: string, action: PlanStep["action"],
  highlightSelectors: string[], labels: string[], calloutNote: string): PlanStep {
  return {
    id: `el8-${id}`, stepNumber, sectionTitle: EL8_SECTION_TITLE, title, instruction,
    urlPath: "post.php?post=24&action=elementor", action,
    highlightSelectors, labels,
    figureCaption: `Figure ${stepNumber} — ${title}`, calloutNote,
  };
}

export const buildEl8Steps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps = [
    el8Step("publish-states", i++, "Publish / Update Button", "Look at the main button at the top right [Publish State]. It says Publish when the page is not live yet, or Update when it is already live. That word tells you what the click will do: Publish makes the page public, and Update refreshes the live page.",
      "screenshot", ["header button"], ["Publish State"], "Publish makes the page public; Update refreshes the live page."),
    el8Step("save-options", i++, "Save Options Arrow", "Click the arrow beside the main button [Save Options] to open the save menu without publishing.",
      "click", ["header button"], ["Save Options"], "The arrow opens safe save choices without publishing."),
    el8Step("save-draft", i++, "Save Draft Option", "Click Save Draft [Save Draft] to keep your edits private — the live page stays as it is. Save as Template stores the layout for reuse. Nothing goes live until you press Publish or Update; to discard changes, reload the editor without saving.",
      "click", ["[role=menu]"], ["Save Draft"], "To discard changes instead, reload the editor without saving."),
  ];
  return { steps, nextIndex: i };
};

export async function waitForEl8Stable(page: Page): Promise<void> {
  await ensureEditorBootedFast(page, 15000);
  await page.waitForTimeout(250);
}

interface El8Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Visible Save Draft row in the open MUI save menu, if any. */
async function el8MenuState(page: Page): Promise<{ menu: El8Box; item: El8Box; text: string } | null> {
  return page.evaluate(() => {
    const menus = document.querySelectorAll('[role="menu"]');
    for (let i = 0; i < menus.length; i++) {
      const m = menus[i] as HTMLElement;
      const cs = window.getComputedStyle(m);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) continue;
      const mr = m.getBoundingClientRect();
      if (mr.width < 20 || mr.height < 20) continue;
      const items = m.querySelectorAll('[role="menuitem"]');
      for (let k = 0; k < items.length; k++) {
        const el = items[k] as HTMLElement;
        const text = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (!/^save draft\b/i.test(text)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 20 || r.height < 10) continue;
        return {
          menu: { x: mr.x, y: mr.y, width: mr.width, height: mr.height },
          item: { x: r.x, y: r.y, width: r.width, height: r.height },
          text,
        };
      }
    }
    return null;
  }).catch(() => null);
}

async function el8ClearTargets(page: Page): Promise<void> {
  await page.evaluate(() => {
    const stale = document.querySelectorAll("[data-el8-target]");
    for (let i = 0; i < stale.length; i++) stale[i].removeAttribute("data-el8-target");
  }).catch(() => undefined);
}

async function el8ClearAnnotations(page: Page): Promise<void> {
  await page.evaluate(() => {
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();
  }).catch(() => undefined);
}

/** Tag the main Publish/Update button; return its visible text or null. */
async function el8TagMainButton(page: Page, tag: string): Promise<string | null> {
  return page.evaluate((t: string) => {
    const groups = [
      document.querySelectorAll("header button, .elementor-app-bar button, #elementor-panel-saver-button-publish"),
      document.querySelectorAll("button"),
    ];
    for (let g = 0; g < groups.length; g++) {
      const buttons = groups[g];
      for (let i = 0; i < buttons.length; i++) {
        const el = buttons[i] as HTMLElement;
        const text = (el.innerText || "").replace(/\s+/g, " ").trim();
        if (!/^(publish|update)$/i.test(text)) continue;
        if (el.getAttribute("role") === "menuitem") continue;
        const cs = window.getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 20 || r.height < 10) continue;
        el.setAttribute("data-el8-target", t);
        return text;
      }
    }
    return null;
  }, tag).catch(() => null);
}

/** Tag the Save Options arrow; return true when visible. */
async function el8TagSaveOptions(page: Page, tag: string): Promise<boolean> {
  return page.evaluate((t: string) => {
    const buttons = document.querySelectorAll(
      'button[aria-label="Save Options"], .elementor-app-bar button[aria-label="Save Options"], #elementor-panel-saver-button-save-options',
    );
    for (let i = 0; i < buttons.length; i++) {
      const el = buttons[i] as HTMLElement;
      const cs = window.getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 5 || r.height < 5) continue;
      el.setAttribute("data-el8-target", t);
      return true;
    }
    return false;
  }, tag).catch(() => false);
}

/** Tag the Save Draft row inside the already-open menu. */
async function el8TagSaveDraft(page: Page, tag: string): Promise<string | null> {
  return page.evaluate((t: string) => {
    const items = document.querySelectorAll('[role="menuitem"]');
    for (let i = 0; i < items.length; i++) {
      const el = items[i] as HTMLElement;
      const text = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (!/^save draft\b/i.test(text)) continue;
      const cs = window.getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 20 || r.height < 10) continue;
      el.setAttribute("data-el8-target", t);
      return text;
    }
    return null;
  }, tag).catch(() => null);
}

/** Open the save menu from a clean state. */
async function el8OpenMenu(page: Page): Promise<{ menu: El8Box; item: El8Box; text: string } | null> {
  await page.keyboard.press("Escape").catch(() => undefined);
  await page.waitForTimeout(220);
  const arrow = page.locator('button[aria-label="Save Options"], #elementor-panel-saver-button-save-options').first();
  if (!(await arrow.isVisible().catch(() => false))) return null;
  await arrow.click({ timeout: 5000 }).catch(() => undefined);
  for (let i = 0; i < 12; i++) {
    const state = await el8MenuState(page);
    if (state) return state;
    await page.waitForTimeout(150);
  }
  return null;
}

/** Wait up to 12s for Elementor's Publish/Update button spinner (autosave/loading) to clear. */
async function el8WaitForPublishSettled(page: Page): Promise<void> {
  for (let i = 0; i < 24; i++) {
    const ready = await page
      .evaluate(() => {
        const btns = document.querySelectorAll("header button, .elementor-app-bar button, #elementor-panel-saver-button-publish");
        for (let k = 0; k < btns.length; k++) {
          const el = btns[k] as HTMLElement;
          if (el.getAttribute("role") === "menuitem") continue;
          const text = (el.innerText || "").replace(/\s+/g, " ").trim();
          if (!/^(publish|update)$/i.test(text)) continue;
          const hasSpinner = !!el.querySelector(".MuiCircularProgress-root, [role='progressbar'], .eicon-loading");
          if (hasSpinner) return false;
          const r = el.getBoundingClientRect();
          if (r.width >= 20 && r.height >= 10) return true;
        }
        return false;
      })
      .catch(() => false);
    if (ready) return;
    await page.waitForTimeout(500).catch(() => undefined);
  }
}

export async function prepareEl8Step(page: Page, stepKey: string): Promise<void> {
  await waitForEl8Stable(page);
  await closeFloatingStructurePanel(page, `el8:${stepKey}`);
  await dismissBlockingModals(page, `el8:${stepKey}`);
  await page.keyboard.press("Escape").catch(() => undefined);
  await page.waitForTimeout(220);
  await el8ClearTargets(page);

  if (stepKey === "publish-states") {
    await el8WaitForPublishSettled(page);
    const text = await el8TagMainButton(page, stepKey);
    if (!text) {
      process.stdout.write(`[section-3-elementor-8:prepare:${stepKey}] Publish/Update button not found\n`);
      return;
    }
    const menu = await el8MenuState(page);
    if (menu) {
      await page.keyboard.press("Escape").catch(() => undefined);
      await page.waitForTimeout(250);
      const still = await el8MenuState(page);
      if (still) {
        await el8ClearTargets(page);
        process.stdout.write(`[section-3-elementor-8:prepare:${stepKey}] save menu stayed open; not capturing a pre-click button\n`);
        return;
      }
    }
    process.stdout.write(`[section-3-elementor-8:prepare:${stepKey}] tagged main button "${text}", menu closed\n`);
    return;
  }

  if (stepKey === "save-options") {
    await el8WaitForPublishSettled(page);
    const tagged = await el8TagSaveOptions(page, stepKey);
    if (!tagged) {
      process.stdout.write(`[section-3-elementor-8:prepare:${stepKey}] Save Options arrow not found\n`);
      return;
    }
    const menu = await el8MenuState(page);
    if (menu) {
      await page.keyboard.press("Escape").catch(() => undefined);
      await page.waitForTimeout(250);
      const still = await el8MenuState(page);
      if (still) {
        await el8ClearTargets(page);
        process.stdout.write(`[section-3-elementor-8:prepare:${stepKey}] save menu would not close; not capturing a pre-click arrow\n`);
        return;
      }
    }
    process.stdout.write(`[section-3-elementor-8:prepare:${stepKey}] tagged Save Options arrow, menu closed\n`);
    return;
  }

  if (stepKey === "save-draft") {
    const opened = await el8OpenMenu(page);
    if (!opened) {
      process.stdout.write(`[section-3-elementor-8:prepare:${stepKey}] Save Options menu did not open\n`);
      return;
    }
    // MUI animates the popover (scale + fade); a tag set mid-animation is
    // lost when React re-renders the row. Wait for the row rect to settle,
    // then tag the node that survives.
    let signature = "";
    let stable = 0;
    for (let i = 0; i < 14 && stable < 2; i++) {
      const state = await el8MenuState(page);
      if (state) {
        const next = `${Math.round(state.item.x)},${Math.round(state.item.y)},${Math.round(state.item.width)},${Math.round(state.item.height)}`;
        if (next === signature) stable++;
        else {
          signature = next;
          stable = 0;
        }
      }
      await page.waitForTimeout(100);
    }
    const menu = await el8MenuState(page);
    if (!menu) {
      process.stdout.write(`[section-3-elementor-8:prepare:${stepKey}] Save Options menu closed before it settled\n`);
      return;
    }
    let text = await el8TagSaveDraft(page, stepKey);
    if (!text) {
      process.stdout.write(`[section-3-elementor-8:prepare:${stepKey}] Save Draft row not found in the open menu\n`);
      return;
    }
    // Re-check after a beat: the popover transition can remount the row.
    await page.waitForTimeout(120);
    const survived = await page.evaluate((t: string) => !!document.querySelector('[data-el8-target="' + t + '"]'), stepKey);
    if (!survived) text = await el8TagSaveDraft(page, stepKey);
    if (!text) {
      process.stdout.write(`[section-3-elementor-8:prepare:${stepKey}] Save Draft row vanished after menu settled\n`);
      return;
    }
    process.stdout.write(`[section-3-elementor-8:prepare:${stepKey}] menu open, tagged "${text}"\n`);
    return;
  }

  throw new Error(`section-3-elementor-8: unknown step "${stepKey}"`);
}

/** Escape closes the save menu; no step saves anything, so no reload. */
export async function restoreEl8Step(page: Page, stepKey: string): Promise<void> {
  try {
    await page.keyboard.press("Escape").catch(() => undefined);
    await page.waitForTimeout(300);
    let menu = await el8MenuState(page);
    if (menu) {
      await page.keyboard.press("Escape").catch(() => undefined);
      await page.waitForTimeout(250);
      menu = await el8MenuState(page);
      if (menu) {
        process.stdout.write(`[section-3-elementor-8:restore:${stepKey}] save menu still open after Escape\n`);
      }
    }
    await el8ClearTargets(page);
    await el8ClearAnnotations(page);
  } catch {
    // Non-fatal; the next prepare starts with Escape and clears stamps.
  }
}

export interface El8AnnotationResult {
  count: number;
  labels: string[];
}

async function el8Measure(page: Page, stepKey: string): Promise<El8Box | null> {
  return page.evaluate((key: string) => {
    let el = document.querySelector('[data-el8-target="' + key + '"]') as HTMLElement | null;
    if (!el && key === "save-draft") {
      // The popover can remount the row after the tag was set; fall back to
      // the visible Save Draft item rather than losing the figure.
      const items = document.querySelectorAll('[role="menuitem"]');
      for (let i = 0; i < items.length; i++) {
        const cand = items[i] as HTMLElement;
        const text = (cand.textContent || "").replace(/\s+/g, " ").trim();
        if (!/^save draft\b/i.test(text)) continue;
        const cs = window.getComputedStyle(cand);
        if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) continue;
        const r = cand.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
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

export async function annotateEl8Step(page: Page, stepKey: string): Promise<El8AnnotationResult> {
  const labels: Record<string, string> = {
    "publish-states": "Publish State",
    "save-options": "Save Options",
    "save-draft": "Save Draft",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-3-elementor-8: unknown step "${stepKey}"`);
  await el8ClearAnnotations(page);
  const hit = await el8Measure(page, stepKey);
  if (!hit) {
    process.stdout.write(`[section-3-elementor-8:annotate:${stepKey}] target stamp missing or hidden\n`);
    return { count: 0, labels: [] };
  }
  const vp = page.viewportSize();
  const vw = vp?.width ?? 1440;
  const vh = vp?.height ?? 1000;
  if (hit.x >= vw || hit.y >= vh || hit.x + hit.width <= 0 || hit.y + hit.height <= 0) {
    process.stdout.write(`[section-3-elementor-8:annotate:${stepKey}] target is off-screen\n`);
    return { count: 0, labels: [] };
  }

  // Top-bar targets get a pointer underneath; the Save Draft row gets one
  // to its left so it never covers the other menu items.
  const topBar = stepKey === "publish-states" || stepKey === "save-options";
  const aw = topBar ? 28 : 100;
  const ah = topBar ? 100 : 28;
  const ax = topBar
    ? Math.max(4, Math.min(hit.x + hit.width / 2 - 14, vw - aw - 4))
    : Math.max(4, hit.x - aw - 10);
  const ay = topBar
    ? Math.max(4, Math.min(hit.y + hit.height + 10, vh - ah - 4))
    : Math.max(4, Math.min(hit.y + hit.height / 2 - 14, vh - ah - 4));

  const boxLeft = Math.max(0, hit.x - 2);
  const boxTop = Math.max(0, hit.y - 2);
  const boxRight = Math.min(vw, hit.x + hit.width + 2);
  const boxBottom = Math.min(vh, hit.y + hit.height + 2);
  const full = { left: boxLeft, top: boxTop, width: boxRight - boxLeft, height: boxBottom - boxTop };
  await page.evaluate(({ b, a, vertical }) => {
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();
    const boxEl = document.createElement("div");
    boxEl.className = "guidebook-annotation-box";
    boxEl.setAttribute("style", "position:fixed;top:" + Math.round(b.top) + "px;left:" + Math.round(b.left) + "px;width:" + Math.round(b.width) + "px;height:" + Math.round(b.height) + "px;border:2.5px solid #e11d48;border-radius:6px;background-color:rgba(225, 29, 72, 0.08);box-shadow:0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25);pointer-events:none;z-index:999999;");
    document.body.appendChild(boxEl);
    const ac = "#e11d48";
    const open = '<svg xmlns="http://www.w3.org/2000/svg" class="guidebook-annotation-badge" style="position:fixed;overflow:visible;pointer-events:none;z-index:1000000;';
    const close = "</svg>";
    let arrow = "";
    if (vertical) {
      // Placed under the target, arrowhead up toward the box.
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + 'px;width:28px;height:100px;">'
        + '<line x1="14" y1="98" x2="14" y2="22" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="14" y1="98" x2="14" y2="22" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M14,4 L5,22 L23,22 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else {
      // Placed left of the target, arrowhead right toward the box.
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + 'px;width:100px;height:28px;">'
        + '<line x1="2" y1="14" x2="78" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="2" y1="14" x2="78" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M96,14 L78,5 L78,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    }
    if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
  }, { b: full, a: { x: ax, y: ay }, vertical: topBar });

  return { count: 1, labels: [label] };
}

export async function captureEl8Screenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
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

export interface El8RenderArgs {
  domain: string;
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

export function renderSaveStatesSection(args: El8RenderArgs): string {
  const { steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 13. Save, Update, and Publish\n\n`;
  md += `Know exactly what each save action does before touching the main button.\n\n`;
  const keys = ["publish-states", "save-options", "save-draft"];
  const fallbackLabels = ["Publish State", "Save Options", "Save Draft"];
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el8-${keys[i]}`);
    const label = step?.step.labels?.join(" + ") || fallbackLabels[i];
    md += `### 13.${i + 1} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, `13.${i + 1}`) || missingNote;
  }
  return md;
}

export const el8Section: SectionModule = {
  id: "section-3-elementor-8",
  title: "Save, Update, and Publish",
  guideTitle: "13. Save, Update, and Publish",
  tocLine: `- [13. Save, Update, and Publish](#13-save-update-and-publish)`,
  takes: [{ key: "steps", slot: "el8", match: (s) => isEl8Step(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderSaveStatesSection({
      domain: ctx.domain,
      steps: taken.steps,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildEl8Steps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isEl8Step(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isEl8Step(s.step));
  },
};
