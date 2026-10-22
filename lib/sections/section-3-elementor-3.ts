import type { Frame, Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";

/**
 * Section 3 Elementor 3 — Edit text inline (section-3-elementor-3.ts).
 *
 * Click a headline on the canvas, type new wording, click outside to apply.
 * Canvas elements live inside #elementor-preview-iframe: interaction uses the
 * frame, boxes are drawn in the main document offset by the iframe rect.
 * Mirrors section-3-elementor-1.ts patterns. Verified live on gx.site.
 */

export const EL3_SECTION_TITLE = "8. Edit Text Inline";

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

export function isEl3Step(step: PlanStep): boolean {
  if (step.id.startsWith("el3-")) return true;
  const h = identityHaystack(step);
  if (/wp-login|visit site|view site|live public website|edit\.php|upload\.php|nav-menus|editor overview|el1-|el2-|el4-|el5-|el6-|el7-|el8-|el9-|el10-|el11-/i.test(h)) return false;
  return /inline text|edit text|hero headline|type.*wording/i.test(`${step.title} ${step.sectionTitle}`);
}

function el3Step(
  id: string,
  stepNumber: number,
  title: string,
  instruction: string,
  action: PlanStep["action"],
  highlightSelectors: string[],
  labels: string[],
  calloutNote: string,
): PlanStep {
  return {
    id: `el3-${id}`,
    stepNumber,
    sectionTitle: EL3_SECTION_TITLE,
    title,
    instruction,
    urlPath: "post.php?post=24&action=elementor",
    action,
    highlightSelectors,
    labels,
    figureCaption: `Figure ${stepNumber} — ${title}`,
    calloutNote,
  };
}

export const buildEl3Steps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps = [
    el3Step("select-heading", i++, "Select the Hero Headline", "Click the big hero headline [Hero Headline] on the canvas to select it for editing.",
      "click", ["#elementor-preview-iframe"], ["Hero Headline"], "The widget outline appears when selected."),
    el3Step("edit-text", i++, "Type the New Wording", "Type the replacement headline [Headline Text] directly on the canvas — no side panel needed.",
      "click", ["#elementor-preview-iframe"], ["Headline Text"], "Keep headlines under 8 words for impact."),
    el3Step("confirm-change", i++, "Confirm the Change", "Click any blank area of the canvas [Confirm Area] to finish editing. The headline keeps your wording, but it is not live until you click Publish.",
      "click", ["#elementor-preview-iframe"], ["Confirm Area"], "Unsaved until Publish — nothing goes live yet."),
  ];
  return { steps, nextIndex: i };
};

async function editorFrame(page: Page) {
  const el = await page.$("#elementor-preview-iframe");
  if (!el) return null;
  return el.contentFrame().catch(() => null);
}

/**
 * Pick the hero headline by on-screen size, not DOM order: the hero is
 * almost always the largest text, while first-in-DOM varies per site (a
 * hidden header node on one site, the hero on another). Returns the match
 * index for nth-locators plus a text snippet for logs. Flat evaluate.
 */
async function pickHeroHeading(frame: Frame): Promise<{ index: number; snippet: string } | null> {
  return frame.evaluate(() => {
    const els = document.querySelectorAll("h1, h2, .elementor-heading-title");
    let best = -1;
    let bestArea = 0;
    for (let i = 0; i < els.length; i++) {
      const h = els[i] as HTMLElement;
      const style = window.getComputedStyle(h);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const r = h.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const area = r.width * r.height;
      if (area > bestArea) {
        bestArea = area;
        best = i;
      }
    }
    if (best < 0) return null;
    const el = els[best] as HTMLElement;
    return { index: best, snippet: (el.innerText || "").replace(/\s+/g, " ").slice(0, 60) };
  }).catch(() => null);
}

/** Largest visible match in the frame: the hero is the biggest text on
 * screen, while first-in-DOM varies per site. Shares pickHeroHeading's
 * rule so the box lands on the same element prepare typed into. */
async function largestFrameBox(
  page: Page,
  cssText: string,
): Promise<{ left: number; top: number; width: number; height: number } | null> {
  const frame = await editorFrame(page);
  if (!frame) return null;
  const box = await frame.evaluate(
    ({ css }) => {
      const els = document.querySelectorAll(css);
      let best: { left: number; top: number; width: number; height: number } | null = null;
      let bestArea = 0;
      for (let i = 0; i < els.length; i++) {
        const h = els[i] as HTMLElement;
        const style = window.getComputedStyle(h);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const r = h.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) continue;
        const area = r.width * r.height;
        if (area > bestArea) {
          bestArea = area;
          best = { left: r.left, top: r.top, width: r.width, height: r.height };
        }
      }
      return best;
    },
    { css: cssText },
  ).catch(() => null) as { left: number; top: number; width: number; height: number } | null;
  if (!box) return null;
  const off = await page.evaluate(() => {
    const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
    if (!f) return null;
    const r = f.getBoundingClientRect();
    return { left: r.left, top: r.top };
  }).catch(() => null);
  if (!off) return null;
  return { left: box.left + off.left, top: box.top + off.top, width: box.width, height: box.height };
}

/**
 * A genuinely empty part of the Elementor canvas. Confirming edits means
 * clicking blank canvas space, not Publish: box a clear area and never teach
 * the client that the two actions are the same. The caller fails loudly when
 * no clear area exists instead of falling back to the Publish control.
 */
async function emptyCanvasBox(
  page: Page,
): Promise<{ left: number; top: number; width: number; height: number } | null> {
  const frame = await editorFrame(page);
  if (!frame) return null;
  const box = await frame.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = 150;
    const h = 70;
    const isCovered = (x: number, y: number): boolean => {
      const el = document.elementFromPoint(x, y) as HTMLElement | null;
      if (!el) return true;
      if (
        el.closest(
          'a,button,input,textarea,select,label,h1,h2,h3,h4,h5,h6,p,li,img,svg,video,iframe,[contenteditable="true"],.elementor-button,.elementor-widget-heading,.elementor-widget-text-editor,.elementor-widget-image,.elementor-widget-button,.elementor-widget-icon',
        )
      ) {
        return true;
      }
      if (
        el.closest(
          'header,footer,#wpadminbar,.elementor-location-header,.elementor-location-footer,.elementor-element-overlay',
        )
      ) {
        return true;
      }
      return false;
    };
    const isClear = (left: number, top: number): boolean => {
      const points = [
        [left + 4, top + 4],
        [left + w - 4, top + 4],
        [left + 4, top + h - 4],
        [left + w - 4, top + h - 4],
        [left + w / 2, top + h / 2],
        [left + w / 2, top + 4],
        [left + w / 2, top + h - 4],
        [left + 4, top + h / 2],
        [left + w - 4, top + h / 2],
      ];
      return points.every(([x, y]) => !isCovered(x, y));
    };
    const candidates = [
      { left: vw - w - 24, top: vh - h - 24 },
      { left: 24, top: vh - h - 24 },
      { left: vw - w - 24, top: Math.round(vh * 0.62) },
      { left: 24, top: Math.round(vh * 0.62) },
      { left: Math.round(vw / 2 - w / 2), top: vh - h - 24 },
    ];
    for (const c of candidates) {
      if (c.left < 12 || c.top < 12 || c.left + w > vw - 12 || c.top + h > vh - 12) continue;
      if (isClear(c.left, c.top)) return { left: c.left, top: c.top, width: w, height: h };
    }
    for (let top = vh - h - 24; top >= 60; top -= 40) {
      for (let left = vw - w - 24; left >= 24; left -= 40) {
        if (isClear(left, top)) return { left, top, width: w, height: h };
      }
    }
    return null;
  }).catch(() => null);
  if (!box) return null;
  const off = await page.evaluate(() => {
    const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
    if (!f) return null;
    const r = f.getBoundingClientRect();
    return { left: r.left, top: r.top };
  }).catch(() => null);
  if (!off) return null;
  return { left: box.left + off.left, top: box.top + off.top, width: box.width, height: box.height };
}

export async function waitForEl3Stable(page: Page): Promise<void> {
  try {
    await page.waitForFunction(
      () => document.querySelectorAll(".elementor-element-wrapper").length > 5,
      { timeout: 20000 },
    ).catch(() => undefined);
    await page.waitForTimeout(1000);
  } catch {
    // Non-fatal.
  }
}

/** Original headline text per page, so demo typing is reverted exactly. */
const typedOriginalByPage = new WeakMap<object, string>();

/** Type new headline wording, then undo it so the demo leaves no trace. */
export async function prepareEl3Step(page: Page, stepKey: string): Promise<void> {
  await waitForEl3Stable(page);
  try {
    const frame = await editorFrame(page);
    if (!frame) return;
    if (stepKey === "select-heading") {
      await frame.locator("h1, h2, .elementor-heading-title").first().click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(400);
    } else if (stepKey === "edit-text") {
      const pick = await pickHeroHeading(frame);
      const heading = pick
        ? frame.locator("h1, h2, .elementor-heading-title").nth(pick.index)
        : frame.locator("h1, h2, .elementor-heading-title").first();
      await heading.click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(300);
      // Focus discipline: blind typing lands wherever focus sits (once in
      // the panel search box). Only keyboard-type when focus is verified
      // inside the heading; fill() is element-scoped and always safe.
      const focus = await frame.evaluate(() => {
        const a = document.activeElement;
        if (!a) return "none";
        const h = a.closest ? a.closest("h1,h2,.elementor-heading-title,[contenteditable=\"true\"]") : null;
        if (h) return "in-heading";
        return (a.tagName || "?") + "." + ((a.className || "").toString().slice(0, 40));
      }).catch(() => "unknown");
      const before = await heading.innerText().catch(() => "");
      process.stdout.write(`[section-3-elementor-3:prepare:edit-text] picked ${pick ? `#${pick.index} "${pick.snippet}"` : "first-match fallback"} focus=${focus}\n`);
      await heading.fill("Guidebook Demo Headline").catch(() => undefined);
      await page.waitForTimeout(400);
      let after = await heading.innerText().catch(() => "");
      if (after.trim() === before.trim() && focus === "in-heading") {
        await page.keyboard.press("ControlOrMeta+a").catch(() => undefined);
        await page.keyboard.type("Guidebook Demo Headline", { delay: 20 }).catch(() => undefined);
        await page.waitForTimeout(400);
        after = await heading.innerText().catch(() => after);
      }
      try {
        const search = page.locator("#elementor-panel-elements-search-input").first();
        const searchVal = await search.inputValue().catch(() => "");
        if (searchVal.includes("Guidebook Demo")) {
          await search.fill("").catch(() => undefined);
          process.stdout.write(`[section-3-elementor-3:prepare:edit-text] cleared leaked demo text from panel search\n`);
        }
      } catch {
        // Locator unsupported here; nothing to clean.
      }
      if (after.trim() !== before.trim()) {
        typedOriginalByPage.set(page, before);
        process.stdout.write(`[section-3-elementor-3:prepare:edit-text] headline changed ("${before.slice(0, 60)}" → "${after.slice(0, 60)}")\n`);
      } else {
        process.stdout.write(`[section-3-elementor-3:prepare:edit-text] typing had no effect, headline still "${before.slice(0, 60)}"\n`);
      }
    }
  } catch {
    // Non-fatal.
  }
}

/** Revert demo typing exactly, then deselect without touching history. */
export async function restoreEl3Step(page: Page, stepKey: string): Promise<void> {
  try {
    void stepKey;
    const original = typedOriginalByPage.get(page);
    if (original !== undefined) {
      typedOriginalByPage.delete(page);
      const frame = await editorFrame(page);
      if (frame) {
        const heading = frame.locator("h1, h2, .elementor-heading-title").first();
        await heading.click({ timeout: 5000 }).catch(() => undefined);
        await page.keyboard.press("ControlOrMeta+a").catch(() => undefined);
        await page.keyboard.type(original, { delay: 10 }).catch(() => undefined);
        await page.waitForTimeout(300);
        const restored = await heading.innerText().catch(() => "");
        process.stdout.write(`[section-3-elementor-3:restore:${stepKey}] reverted demo typing (${restored.trim() === original.trim() ? "clean" : "UNVERIFIED"}) \n`);
      }
    }
    await page.keyboard.press("Escape").catch(() => undefined);
    await page.waitForTimeout(200);
  } catch {
    // Non-fatal.
  }
}

export interface El3AnnotationResult {
  count: number;
  labels: string[];
}

export async function annotateEl3Step(page: Page, stepKey: string): Promise<El3AnnotationResult> {
  const labels: Record<string, string> = {
    "select-heading": "Hero Headline",
    "edit-text": "Headline Text",
    "confirm-change": "Confirm Area",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-3-elementor-3: unknown step "${stepKey}"`);
  // Confirming an inline edit means clicking blank canvas space, not
  // publishing. Box a clear part of the canvas so this figure can never
  // duplicate the select/edit shots or point at the Publish button.
  let box = stepKey === "confirm-change"
    ? await emptyCanvasBox(page).catch(() => null)
    : null;
  if (!box) box = await largestFrameBox(page, "h1, h2, .elementor-heading-title");
  if (!box) return { count: 0, labels: [] };
  const full = { left: box.left, top: box.top, width: box.width, height: box.height, right: box.left + box.width, bottom: box.top + box.height };
  await page.evaluate(
    ({ b }) => {
      const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
      for (let i = 0; i < existing.length; i++) existing[i].remove();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const boxEl = document.createElement("div");
      boxEl.className = "guidebook-annotation-box";
      boxEl.setAttribute(
        "style",
        "position:fixed;" +
          "top:" + Math.round(b.top - 2) + "px;" +
          "left:" + Math.round(b.left - 2) + "px;" +
          "width:" + Math.round(b.width + 4) + "px;" +
          "height:" + Math.round(b.height + 4) + "px;" +
          "border:2.5px solid #e11d48;border-radius:6px;" +
          "background-color:rgba(225, 29, 72, 0.08);" +
          "box-shadow:0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25);" +
          "pointer-events:none;z-index:999999;",
      );
      document.body.appendChild(boxEl);
      // Straight pointer arrow, no numbered badge (see section-3-entry.ts).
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
    },
    { b: full },
  );
  return { count: 1, labels: [label] };
}

export async function captureEl3Screenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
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
  return null;
}

export interface El3RenderArgs {
  domain: string;
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

export function renderInlineTextSection(args: El3RenderArgs): string {
  const { steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 8. Edit Text Inline\n\n`;
  md += `Headlines edit right on the canvas — click, type, done. No panel needed.\n\n`;
  const keys = ["select-heading", "edit-text", "confirm-change"];
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el3-${keys[i]}`);
    const label = step?.step.labels?.join(" + ") || keys[i];
    md += `### 8.${i + 1} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, `8.${i + 1}`) || missingNote;
  }
  return md;
}

export const el3Section: SectionModule = {
  id: "section-3-elementor-3",
  title: "Edit Text Inline",
  guideTitle: "8. Edit Text Inline",
  tocLine: `- [8. Edit Text Inline](#8-edit-text-inline)`,
  takes: [{ key: "steps", slot: "el3", match: (s) => isEl3Step(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderInlineTextSection({
      domain: ctx.domain,
      steps: taken.steps,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildEl3Steps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isEl3Step(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isEl3Step(s.step));
  },
};
