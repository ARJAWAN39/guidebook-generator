import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";

/**
 * Section 3 Elementor 9 — Revision history and undo
 * (section-3-elementor-9.ts). Open History, view the Actions and Revisions
 * tabs. View-only: nothing is restored and nothing is saved.
 */

export const EL9_SECTION_TITLE = "12. Revision History and Undo";

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

export function isEl9Step(step: PlanStep): boolean {
  if (step.id.startsWith("el9-")) return true;
  const h = identityHaystack(step);
  if (/wp-login|visit site|view site|live public website|edit\.php|upload\.php|nav-menus|editor overview|el1-|el2-|el3-|el4-|el5-|el6-|el7-|el8-/i.test(h)) return false;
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
    el9Step("open-history", i++, "Open the History Panel", "Click the clock icon [History Panel] in the top bar to see every edit action.",
      "click", ["header button[aria-label*='History' i]"], ["History Panel"], "Every edit is listed, newest first."),
    el9Step("actions-tab", i++, "Actions Tab — Step Back", "Read the Actions list [Actions Tab]. Clicking any entry jumps the page back to that moment.",
      "screenshot", ["header button[aria-label*='History' i]"], ["Actions Tab"], "Undo without keyboard shortcuts."),
    el9Step("revisions-tab", i++, "Revisions Tab — Saved Versions", "Switch to the Revisions tab [Revisions Tab] to browse snapshots saved across days. Look only — do not restore during this tour.",
      "click", ["header button[aria-label*='History' i]"], ["Revisions Tab"], "Yesterday's version is always recoverable."),
  ];
  return { steps, nextIndex: i };
}

export async function waitForEl9Stable(page: Page): Promise<void> {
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

export async function prepareEl9Step(page: Page, stepKey: string): Promise<void> {
  await waitForEl9Stable(page);
  try {
    if (stepKey === "open-history" || stepKey === "actions-tab" || stepKey === "revisions-tab") {
      await page.click("header button[aria-label*='History' i]").catch(() => undefined);
      await page.waitForTimeout(600);
    }
    if (stepKey === "revisions-tab") {
      const tabs = page.locator("button");
      const n = await tabs.count().catch(() => 0);
      for (let i = 0; i < n; i++) {
        const t = await tabs.nth(i).innerText().catch(() => "");
        if (/^revisions$/i.test(t.trim())) {
          await tabs.nth(i).click({ timeout: 4000 }).catch(() => undefined);
          break;
        }
      }
      await page.waitForTimeout(500);
    }
  } catch {
    // Non-fatal.
  }
}

/** Close the History panel to restore neutral state. */
export async function restoreEl9Step(page: Page, _stepKey: string): Promise<void> {
  try {
    await page.keyboard.press("Escape").catch(() => undefined);
    await page.waitForTimeout(300);
  } catch {
    // Non-fatal.
  }
}

export interface El9AnnotationResult {
  count: number;
  labels: string[];
}

export async function annotateEl9Step(page: Page, stepKey: string): Promise<El9AnnotationResult> {
  const labels: Record<string, string> = {
    "open-history": "History Panel",
    "actions-tab": "Actions Tab",
    "revisions-tab": "Revisions Tab",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-3-elementor-9: unknown step "${stepKey}"`);
  const box = await page.evaluate((key) => {
    if (key === "actions-tab" || key === "revisions-tab") {
      const btns = document.querySelectorAll("button");
      for (let i = 0; i < btns.length; i++) {
        const h = btns[i] as HTMLElement;
        const style = window.getComputedStyle(h);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const t = (h.innerText || "").trim().toLowerCase();
        const want = key === "actions-tab" ? "actions" : "revisions";
        if (t !== want) continue;
        const r = h.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) continue;
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      }
      return null;
    }
    const btn = document.querySelector("header button[aria-label*='History' i]") as HTMLElement | null;
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;
    return { left: r.left, top: r.top, width: r.width, height: r.height };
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
    const badge = document.createElement("div");
    badge.className = "guidebook-annotation-badge";
    badge.setAttribute("style", "position:fixed;top:" + Math.max(4, Math.min(Math.round(b.bottom - 15), vh - 34)) + "px;left:" + Math.max(4, Math.min(Math.round(b.right - 15), vw - 34)) + "px;width:30px;height:30px;background-color:#e11d48;color:#ffffff;font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;font-size:19px;font-weight:800;line-height:30px;text-align:center;border-radius:50%;box-shadow:0 0 0 2.5px #ffffff, 0 3px 10px rgba(0, 0, 0, 0.45);pointer-events:none;z-index:1000000;display:flex;align-items:center;justify-content:center;");
    badge.textContent = "↖";
    document.body.appendChild(badge);
  }, { b: full });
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
  let md = `## 12. Revision History and Undo\n\n`;
  md += `Every edit is reversible: step back actions or restore saved snapshots.\n\n`;
  const keys = ["open-history", "actions-tab", "revisions-tab"];
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el9-${keys[i]}`);
    const label = step?.step.labels?.join(" + ") || keys[i];
    md += `### 12.${i + 1} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, `12.${i + 1}`) || missingNote;
  }
  return md;
}

export const el9Section: SectionModule = {
  id: "section-3-elementor-9",
  title: "Revision History and Undo",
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
