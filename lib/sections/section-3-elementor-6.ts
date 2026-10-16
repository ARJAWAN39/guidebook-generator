import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";

/**
 * Section 3 Elementor 6 — Add and remove sections
 * (section-3-elementor-6.ts). Insert a section via the canvas + button,
 * verify it, then delete it. Restore reloads to discard everything.
 */

export const EL6_SECTION_TITLE = "11. Add and Remove Sections";

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

export function isEl6Step(step: PlanStep): boolean {
  if (step.id.startsWith("el6-")) return true;
  const h = identityHaystack(step);
  if (/wp-login|visit site|view site|live public website|edit\.php|upload\.php|nav-menus|editor overview|el1-|el2-|el3-|el4-|el5-|el7-|el8-|el9-|el10-|el11-/i.test(h)) return false;
  return /add.*section|remove.*section|delete.*section|new section/i.test(`${step.title} ${step.sectionTitle}`);
}

function el6Step(id: string, stepNumber: number, title: string, instruction: string, action: PlanStep["action"],
  highlightSelectors: string[], labels: string[], calloutNote: string): PlanStep {
  return {
    id: `el6-${id}`, stepNumber, sectionTitle: EL6_SECTION_TITLE, title, instruction,
    urlPath: "post.php?post=24&action=elementor", action,
    highlightSelectors, labels,
    figureCaption: `Figure ${stepNumber} — ${title}`, calloutNote,
  };
}

export const buildEl6Steps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps = [
    el6Step("add-section", i++, "Add a New Section", "Click the + button [Add Section] at the bottom of the canvas and pick a column layout.",
      "click", ["#elementor-preview-iframe"], ["Add Section"], "New empty section appears, ready for widgets."),
    el6Step("verify-section", i++, "Verify the New Section", "Confirm the blank section [New Section] sits where expected before filling it.",
      "screenshot", ["#elementor-preview-iframe"], ["New Section"], "Empty sections cost nothing until published."),
    el6Step("remove-section", i++, "Remove the Section", "Right-click the section handle and Delete [Delete Section]. Reload discards it since nothing was saved.",
      "click", ["#elementor-preview-iframe"], ["Delete Section"], "Deleted sections return via History if needed."),
  ];
  return { steps, nextIndex: i };
}

async function editorFrame(page: Page) {
  const el = await page.$("#elementor-preview-iframe");
  if (!el) return null;
  return el.contentFrame().catch(() => null);
}

export async function waitForEl6Stable(page: Page): Promise<void> {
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

export async function prepareEl6Step(page: Page, stepKey: string): Promise<void> {
  await waitForEl6Stable(page);
  try {
    const frame = await editorFrame(page);
    if (!frame) return;
    if (stepKey === "add-section") {
      await frame.locator(".elementor-add-section-button").first().click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(600);
      await frame.locator("[data-structure='100']").first().click({ timeout: 4000 }).catch(() => undefined);
      await page.waitForTimeout(500);
    }
    if (stepKey === "remove-section") {
      const handle = frame.locator(".elementor-section .elementor-element-overlay, .elementor-element-edit-mode").first();
      await handle.click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(300);
    }
  } catch {
    // Non-fatal.
  }
}

/** Reload to discard the added/removed section (nothing was saved). */
export async function restoreEl6Step(page: Page, stepKey: string): Promise<void> {
  try {
    if (stepKey === "remove-section" || stepKey === "add-section") {
      await page.reload({ waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => undefined);
      await waitForEl6Stable(page);
    }
  } catch {
    // Non-fatal.
  }
}

export interface El6AnnotationResult {
  count: number;
  labels: string[];
}

export async function annotateEl6Step(page: Page, stepKey: string): Promise<El6AnnotationResult> {
  const labels: Record<string, string> = {
    "add-section": "Add Section",
    "verify-section": "New Section",
    "remove-section": "Delete Section",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-3-elementor-6: unknown step "${stepKey}"`);
  const box = await page.evaluate(() => {
    const picks = [
      ".elementor-add-section-button",
      ".elementor-section:last-child",
      "#elementor-preview-iframe",
    ];
    for (let s = 0; s < picks.length; s++) {
      const els = document.querySelectorAll(picks[s]);
      for (let i = 0; i < els.length; i++) {
        const h = els[i] as HTMLElement;
        const style = window.getComputedStyle(h);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const r = h.getBoundingClientRect();
        if (r.width < 20 || r.height < 20) continue;
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      }
    }
    return null;
  }).catch(() => null) as { left: number; top: number; width: number; height: number } | null;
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

export async function captureEl6Screenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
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

export interface El6RenderArgs {
  domain: string;
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

export function renderSectionsManage(args: El6RenderArgs): string {
  const { steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 11. Add and Remove Sections\n\n`;
  md += `Grow the page with new sections, drop the ones you don't need.\n\n`;
  const keys = ["add-section", "verify-section", "remove-section"];
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el6-${keys[i]}`);
    const label = step?.step.labels?.join(" + ") || keys[i];
    md += `### 11.${i + 1} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, `11.${i + 1}`) || missingNote;
  }
  return md;
}

export const el6Section: SectionModule = {
  id: "section-3-elementor-6",
  title: "Add and Remove Sections",
  guideTitle: "11. Add and Remove Sections",
  tocLine: `- [11. Add and Remove Sections](#11-add-and-remove-sections)`,
  takes: [{ key: "steps", slot: "el6", match: (s) => isEl6Step(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderSectionsManage({
      domain: ctx.domain,
      steps: taken.steps,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildEl6Steps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isEl6Step(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isEl6Step(s.step));
  },
};
