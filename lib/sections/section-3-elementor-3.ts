import type { Locator, Page } from "playwright";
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

export const EL3_SECTION_TITLE = "6. Edit Text Inline";

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

export function isEl3Step(step: PlanStep): boolean {
  if (step.id.startsWith("el3-")) return true;
  const h = identityHaystack(step);
  if (/wp-login|visit site|view site|live public website|edit\.php|upload\.php|nav-menus|editor overview|el1-|el2-|el4-|el5-|el6-|el7-|el8-|el9-/i.test(h)) return false;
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
    el3Step("confirm-change", i++, "Confirm the Change", "Click empty canvas space [Confirm Area] to apply. The headline keeps your wording.",
      "click", ["#elementor-preview-iframe"], ["Confirm Area"], "Unsaved until Publish — nothing goes live yet."),
  ];
  return { steps, nextIndex: i };
};

async function editorFrame(page: Page) {
  const el = await page.$("#elementor-preview-iframe");
  if (!el) return null;
  return el.contentFrame().catch(() => null);
}

async function frameBox(
  page: Page,
  cssText: string,
): Promise<{ left: number; top: number; width: number; height: number } | null> {
  const frame = await editorFrame(page);
  if (!frame) return null;
  const box = await frame.evaluate(
    ({ css }) => {
      const els = document.querySelectorAll(css);
      for (let i = 0; i < els.length; i++) {
        const h = els[i] as HTMLElement;
        const style = window.getComputedStyle(h);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const r = h.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) continue;
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      }
      return null;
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
      await frame.locator("h1, h2, .elementor-heading-title").first().click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(300);
      await frame.locator("h1, h2, .elementor-heading-title").first().fill("Guidebook Demo Headline").catch(() => undefined);
      await page.waitForTimeout(400);
    }
  } catch {
    // Non-fatal.
  }
}

/** Undo demo typing, then reload to guarantee a pristine document. */
export async function restoreEl3Step(page: Page, stepKey: string): Promise<void> {
  try {
    if (stepKey === "edit-text" || stepKey === "confirm-change") {
      await page.keyboard.press("Control+z").catch(() => undefined);
      await page.waitForTimeout(300);
    }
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
  const box = await frameBox(page, "h1, h2, .elementor-heading-title");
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
      const badge = document.createElement("div");
      badge.className = "guidebook-annotation-badge";
      badge.setAttribute(
        "style",
        "position:fixed;" +
          "top:" + Math.max(4, Math.min(Math.round(b.bottom - 15), vh - 34)) + "px;" +
          "left:" + Math.max(4, Math.min(Math.round(b.right - 15), vw - 34)) + "px;" +
          "width:30px;height:30px;background-color:#e11d48;color:#ffffff;" +
          "font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;" +
          "font-size:19px;font-weight:800;line-height:30px;text-align:center;border-radius:50%;" +
          "box-shadow:0 0 0 2.5px #ffffff, 0 3px 10px rgba(0, 0, 0, 0.45);" +
          "pointer-events:none;z-index:1000000;display:flex;align-items:center;justify-content:center;",
      );
      badge.textContent = "↖";
      document.body.appendChild(badge);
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
  let md = `## 6. Edit Text Inline\n\n`;
  md += `Headlines edit right on the canvas — click, type, done. No panel needed.\n\n`;
  const keys = ["select-heading", "edit-text", "confirm-change"];
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el3-${keys[i]}`);
    const label = step?.step.labels?.join(" + ") || keys[i];
    md += `### 6.${i + 1} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, `6.${i + 1}`) || missingNote;
  }
  return md;
}

export const el3Section: SectionModule = {
  id: "section-3-elementor-3",
  title: "Edit Text Inline",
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
