import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";

/**
 * Section 3 Elementor 7 — Duplicate a section
 * (section-3-elementor-7.ts). Right-click a section, duplicate it, verify
 * the twin. Restore reloads to discard (nothing saved).
 */

export const EL7_SECTION_TITLE = "10. Duplicate a Section";

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

export function isEl7Step(step: PlanStep): boolean {
  if (step.id.startsWith("el7-")) return true;
  const h = identityHaystack(step);
  if (/wp-login|visit site|view site|live public website|edit\.php|upload\.php|nav-menus|editor overview|el1-|el2-|el3-|el4-|el5-|el6-|el8-|el9-|el10-|el11-/i.test(h)) return false;
  return /duplicate|copy.*section|twin|clone/i.test(`${step.title} ${step.sectionTitle}`);
}

function el7Step(id: string, stepNumber: number, title: string, instruction: string, action: PlanStep["action"],
  highlightSelectors: string[], labels: string[], calloutNote: string): PlanStep {
  return {
    id: `el7-${id}`, stepNumber, sectionTitle: EL7_SECTION_TITLE, title, instruction,
    urlPath: "post.php?post=24&action=elementor", action,
    highlightSelectors, labels,
    figureCaption: `Figure ${stepNumber} — ${title}`, calloutNote,
  };
}

export const buildEl7Steps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps = [
    el7Step("select-section", i++, "Select the Section", "Click any section on the canvas [Page Section] to select it for duplication.",
      "click", ["#elementor-preview-iframe"], ["Page Section"], "Selected sections show blue handles."),
    el7Step("duplicate-section", i++, "Duplicate It", "Right-click the section and choose Duplicate [Duplicate Action]. An identical twin appears below.",
      "click", ["#elementor-preview-iframe"], ["Duplicate Action"], "Fastest way to repeat a styled block."),
    el7Step("verify-copy", i++, "Verify the Twin", "Confirm the duplicated section [Section Copy] sits directly under the original.",
      "screenshot", ["#elementor-preview-iframe"], ["Section Copy"], "Edit the copy freely — the original is untouched."),
  ];
  return { steps, nextIndex: i };
}

async function editorFrame(page: Page) {
  const el = await page.$("#elementor-preview-iframe");
  if (!el) return null;
  return el.contentFrame().catch(() => null);
}

export async function waitForEl7Stable(page: Page): Promise<void> {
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

export async function prepareEl7Step(page: Page, stepKey: string): Promise<void> {
  await waitForEl7Stable(page);
  try {
    const frame = await editorFrame(page);
    if (!frame) return;
    if (stepKey === "duplicate-section" || stepKey === "verify-copy") {
      const sec = frame.locator(".elementor-section, section.elementor-section").first();
      await sec.click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(300);
    }
    if (stepKey === "duplicate-section") {
      const sec = frame.locator(".elementor-section, section.elementor-section").first();
      await sec.click({ button: "right", timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(500);
      await page.locator("text=Duplicate").first().click({ timeout: 4000 }).catch(() => undefined);
      await page.waitForTimeout(600);
    }
  } catch {
    // Non-fatal.
  }
}

/** Reload to discard the duplicated section (nothing saved). */
export async function restoreEl7Step(page: Page, stepKey: string): Promise<void> {
  try {
    if (stepKey === "duplicate-section" || stepKey === "verify-copy") {
      await page.reload({ waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => undefined);
      await waitForEl7Stable(page);
    }
  } catch {
    // Non-fatal.
  }
}

export interface El7AnnotationResult {
  count: number;
  labels: string[];
}

export async function annotateEl7Step(page: Page, stepKey: string): Promise<El7AnnotationResult> {
  const labels: Record<string, string> = {
    "select-section": "Page Section",
    "duplicate-section": "Duplicate Action",
    "verify-copy": "Section Copy",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-3-elementor-7: unknown step "${stepKey}"`);
  const box = await page.evaluate((key) => {
    const picks: string[] = key === "duplicate-section"
      ? ["text=Duplicate", ".elementor-context-menu"]
      : [".elementor-section:last-child", "#elementor-preview-iframe"];
    for (let s = 0; s < picks.length; s++) {
      let els: NodeListOf<Element>;
      try {
        els = document.querySelectorAll(picks[s]);
      } catch {
        continue;
      }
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
  }, stepKey).catch(() => null) as { left: number; top: number; width: number; height: number } | null;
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

export async function captureEl7Screenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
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

export interface El7RenderArgs {
  domain: string;
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

export function renderDuplicateSection(args: El7RenderArgs): string {
  const { steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 10. Duplicate a Section\n\n`;
  md += `Repeat a styled block in seconds — no rebuilding.\n\n`;
  const keys = ["select-section", "duplicate-section", "verify-copy"];
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el7-${keys[i]}`);
    const label = step?.step.labels?.join(" + ") || keys[i];
    md += `### 10.${i + 1} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, `10.${i + 1}`) || missingNote;
  }
  return md;
}

export const el7Section: SectionModule = {
  id: "section-3-elementor-7",
  title: "Duplicate a Section",
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildEl7Steps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isEl7Step(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isEl7Step(s.step));
  },
};
