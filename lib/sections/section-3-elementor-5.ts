import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";

/**
 * Section 3 Elementor 5 — Update buttons and links
 * (section-3-elementor-5.ts). Select the CTA button, rewrite its label,
 * repoint its URL. No save is ever clicked; restore reloads to discard.
 */

export const EL5_SECTION_TITLE = "10. Update Buttons and Links";

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

export function isEl5Step(step: PlanStep): boolean {
  if (step.id.startsWith("el5-")) return true;
  const h = identityHaystack(step);
  if (/wp-login|visit site|view site|live public website|edit\.php|upload\.php|nav-menus|editor overview|el1-|el2-|el3-|el4-|el6-|el7-|el8-|el9-|el10-|el11-/i.test(h)) return false;
  return /button.*(label|text|url|link)|cta|call to action/i.test(`${step.title} ${step.sectionTitle}`);
}

function el5Step(id: string, stepNumber: number, title: string, instruction: string, action: PlanStep["action"],
  highlightSelectors: string[], labels: string[], calloutNote: string): PlanStep {
  return {
    id: `el5-${id}`, stepNumber, sectionTitle: EL5_SECTION_TITLE, title, instruction,
    urlPath: "post.php?post=24&action=elementor", action,
    highlightSelectors, labels,
    figureCaption: `Figure ${stepNumber} — ${title}`, calloutNote,
  };
}

export const buildEl5Steps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps = [
    el5Step("select-button", i++, "Select the CTA Button", "Click the VIEW PRODUCTS button [CTA Button] on the canvas to select it.",
      "click", ["#elementor-preview-iframe"], ["CTA Button"], "Its settings open in the side panel."),
    el5Step("edit-button-text", i++, "Rewrite the Button Label", "Change the button text [Button Text] in the Content tab to the new wording.",
      "click", ["#elementor-preview-iframe"], ["Button Text"], "Short labels convert best: 2–4 words."),
    el5Step("set-button-url", i++, "Repoint the Button Link", "Type the destination address in the Link field [Button Link] so clicks land correctly.",
      "click", ["#elementor-preview-iframe"], ["Button Link"], "Use full https addresses, never bare domains."),
  ];
  return { steps, nextIndex: i };
};

async function editorFrame(page: Page) {
  const el = await page.$("#elementor-preview-iframe");
  if (!el) return null;
  return el.contentFrame().catch(() => null);
}

export async function waitForEl5Stable(page: Page): Promise<void> {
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

/** Select the CTA button, edit its label, set its URL (all unsaved). */
export async function prepareEl5Step(page: Page, stepKey: string): Promise<void> {
  await waitForEl5Stable(page);
  try {
    const frame = await editorFrame(page);
    if (!frame) return;
    if (stepKey === "select-button" || stepKey === "edit-button-text" || stepKey === "set-button-url") {
      const btn = frame.locator("a:has-text('VIEW PRODUCTS'), .elementor-button").first();
      await btn.click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(400);
    }
    if (stepKey === "edit-button-text") {
      await page.locator("input[data-setting='text']").first().fill("Guidebook Demo Button").catch(() => undefined);
      await page.waitForTimeout(400);
    }
    if (stepKey === "set-button-url") {
      await page.locator("input[data-setting='url'], input[placeholder*='URL' i]").first().fill("https://example.test/demo").catch(() => undefined);
      await page.waitForTimeout(400);
    }
  } catch {
    // Non-fatal.
  }
}

/** Reload to discard all unsaved button edits. */
export async function restoreEl5Step(page: Page, stepKey: string): Promise<void> {
  try {
    if (stepKey === "edit-button-text" || stepKey === "set-button-url") {
      await page.reload({ waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => undefined);
      await waitForEl5Stable(page);
    }
  } catch {
    // Non-fatal.
  }
}

export interface El5AnnotationResult {
  count: number;
  labels: string[];
}

async function mainDocBox(page: Page, wantText: string): Promise<{ left: number; top: number; width: number; height: number } | null> {
  return page.evaluate((want) => {
    const els = document.querySelectorAll("input, button");
    for (let i = 0; i < els.length; i++) {
      const h = els[i] as HTMLElement;
      const style = window.getComputedStyle(h);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const label = ((h as HTMLInputElement).placeholder || "") + " " + ((h as HTMLInputElement).value || "") + " " + (h.getAttribute("data-setting") || "");
      if (label.toLowerCase().indexOf(want.toLowerCase()) === -1 && (h.innerText || "").indexOf(want) === -1) continue;
      const r = h.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) continue;
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    }
    return null;
  }, wantText).catch(() => null) as Promise<{ left: number; top: number; width: number; height: number } | null>;
}

async function frameButtonBox(page: Page): Promise<{ left: number; top: number; width: number; height: number } | null> {
  const frame = await editorFrame(page);
  if (!frame) return null;
  const r = await frame.evaluate(() => {
    const els = document.querySelectorAll("a.elementor-button, .elementor-button");
    for (let i = 0; i < els.length; i++) {
      const h = els[i] as HTMLElement;
      const b = h.getBoundingClientRect();
      if (b.width > 40 && b.height > 10) return { left: b.left, top: b.top, width: b.width, height: b.height };
    }
    return null;
  }).catch(() => null) as { left: number; top: number; width: number; height: number } | null;
  if (!r) return null;
  const off = await page.evaluate(() => {
    const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
    if (!f) return null;
    const b = f.getBoundingClientRect();
    return { left: b.left, top: b.top };
  }).catch(() => null);
  if (!off) return null;
  return { left: r.left + off.left, top: r.top + off.top, width: r.width, height: r.height };
}

export async function annotateEl5Step(page: Page, stepKey: string): Promise<El5AnnotationResult> {
  const labels: Record<string, string> = {
    "select-button": "CTA Button",
    "edit-button-text": "Button Text",
    "set-button-url": "Button Link",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-3-elementor-5: unknown step "${stepKey}"`);
  const box = stepKey === "select-button"
    ? await frameButtonBox(page)
    : await mainDocBox(page, stepKey === "edit-button-text" ? "text" : "url");
  if (!box) return { count: 0, labels: [] };
  const full = { left: box.left, top: box.top, width: box.width, height: box.height, right: box.left + box.width, bottom: box.top + box.height };
  await page.evaluate(({ b }) => {
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const boxEl = document.createElement("div");
    boxEl.className = "guidebook-annotation-box";
    boxEl.setAttribute("style", "position:fixed;top:" + Math.round(b.top - 2) + "px;left:" + Math.round(b.left - 2) + "px;width:" + Math.round(b.width + 4) + "px;height:" + Math.round(b.height + 4) + "px;border:2.5px solid #e11d48;border-radius:6px;background-color:rgba(225, 29, 72, 0.08);box-shadow:0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25);pointer-events:none;z-index:999999;");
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
  }, { b: full });
  return { count: 1, labels: [label] };
}

export async function captureEl5Screenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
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

export interface El5RenderArgs {
  domain: string;
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

export function renderButtonsSection(args: El5RenderArgs): string {
  const { steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 10. Update Buttons and Links\n\n`;
  md += `Buttons are widgets: select one, rewrite its label, repoint its link.\n\n`;
  const keys = ["select-button", "edit-button-text", "set-button-url"];
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el5-${keys[i]}`);
    const label = step?.step.labels?.join(" + ") || keys[i];
    md += `### 10.${i + 1} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, `10.${i + 1}`) || missingNote;
  }
  return md;
}

export const el5Section: SectionModule = {
  id: "section-3-elementor-5",
  title: "Update Buttons and Links",
  guideTitle: "10. Update Buttons and Links",
  tocLine: `- [10. Update Buttons and Links](#10-update-buttons-and-links)`,
  takes: [{ key: "steps", slot: "el5", match: (s) => isEl5Step(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderButtonsSection({
      domain: ctx.domain,
      steps: taken.steps,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildEl5Steps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isEl5Step(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isEl5Step(s.step));
  },
};
