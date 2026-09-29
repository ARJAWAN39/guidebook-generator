import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";

/**
 * Section 3 Elementor 1 — Editor overview (section-3-elementor-1.ts).
 *
 * Orients the user in the editor right after entry: top bar, left Elements
 * panel, canvas. Mirrors section-3-entry.ts exactly: builders, matchers,
 * annotate (flat evaluate, fixed boxes), capture with PII masking, render,
 * section module. No new frameworks.
 *
 * Selectors verified against the LIVE gx.site editor (post-24,
 * Elementor MUI top-bar UI): aria-labels "Add Element", "History",
 * "Preview Changes", device labels "Desktop" / "Tablet Portrait (up to
 * 1024px)" / "Mobile Portrait (up to 767px)", panel tabs
 * .elementor-component-tab, search #elementor-panel-elements-search-input,
 * tiles .elementor-element-wrapper, canvas #elementor-preview-iframe.
 *
 * Provisional: guide heading "## 4." and Figure "4.N" labels — confirm numbering.
 */

export const EL1_SECTION_TITLE = "4. Elementor Editor Overview";

/** Controls deliberately NOT covered here (rule 7), with reasons. */
export const EL1_OUT_OF_SCOPE: Array<{ control: string; reason: string }> = [
  { control: "Main Menu (logo/hamburger)", reason: "SKIP if hidden (0x0 in this UI version) — verified live" },
  { control: "Angie AI assistant", reason: "AI upsell, not a core editing control" },
  { control: "Astra Settings icon", reason: "Theme-specific, not core Elementor" },
  { control: "Notes (comments)", reason: "Collaboration feature — later file" },
  { control: "More (...) menu", reason: "Overflow menu — later file" },
  { control: "Checklist / What's New", reason: "Onboarding promos, not editing controls" },
  { control: "Finder (Cmd+E)", reason: "Keyboard shortcuts — file 12" },
  { control: "Structure toggle + panel", reason: "Navigator — file 11" },
  { control: "Custom Widget (Try for free)", reason: "Paid upsell panel, informational only" },
  { control: "Save Options (purple arrow)", reason: "Publishing options — later file" },
];

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

/** Section membership: editor-overview steps only. */
export function isEl1Step(step: PlanStep): boolean {
  const h = identityHaystack(step);
  if (/wp-login|visit site|view site|live public website|edit\.php|upload\.php|nav-menus/i.test(h)) return false;
  return /editor overview|el1-/i.test(`${step.id} ${step.title} ${step.sectionTitle}`);
}

// ---------------------------------------------------------------------------
// Step builders. One step = one user action. figureCaption renumbered later.
// ---------------------------------------------------------------------------

function el1Step(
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
    id: `el1-${id}`,
    stepNumber,
    sectionTitle: EL1_SECTION_TITLE,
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

export const buildEl1Steps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps = [
    el1Step("menu", i++, "Top Bar — Main Menu", "Look at the Elementor menu area [Main Menu] at the top-left of the editor. If visible, it opens Site Settings and the exit back to WordPress.",
      "screenshot", undefined, ["header button[aria-label*='Menu' i]"], ["Main Menu"], "Hidden (0x0) in the current top-bar UI — skipped when absent."),
    el1Step("add", i++, "Top Bar — Add Element", "Look at the + button [Add Element] at the top-left. It inserts new content without scrolling the canvas.",
      "screenshot", undefined, ["header button[aria-label='Add Element']"], ["Add Element"], "Use it to start new content from the top bar."),
    el1Step("history", i++, "Top Bar — History", "Look at the clock icon [History] in the top bar. It lists every edit action and saved revision for undo.",
      "screenshot", undefined, ["header button[aria-label='History']"], ["History"], "Your safety net — any mistake can be undone here."),
    el1Step("switcher", i++, "Top Bar — Document Switcher", "Look at the Home dropdown [Document Switcher] in the center of the top bar. It shows the open page and switches documents.",
      "screenshot", undefined, ["header button"], ["Document Switcher"], "Confirm you are editing the intended page."),
    el1Step("devices", i++, "Top Bar — Responsive Preview Icons", "Look at the Desktop, Tablet, and Mobile icons [Responsive Icons] beside the document switcher. They preview the page at each width.",
      "screenshot", undefined, [
        "header button[aria-label='Desktop']",
        "header button[aria-label*='Tablet Portrait' i]",
        "header button[aria-label*='Mobile Portrait' i]",
      ], ["Desktop", "Tablet", "Mobile"], "Always check Mobile before publishing."),
    el1Step("preview", i++, "Top Bar — Preview Changes", "Look at the eye icon [Preview Changes] near the top-right. It opens the unsaved draft in a new tab.",
      "screenshot", undefined, ["header button[aria-label='Preview Changes']"], ["Preview Changes"], "Review before publishing."),
    el1Step("publish", i++, "Top Bar — Publish Button", "Look at the green Publish button [Publish] at the top-right. It saves all edits live — never click it during this tour.",
      "screenshot", undefined, ["header button"], ["Publish"], "Only click after desktop + mobile review."),
    el1Step("tabs", i++, "Panel Tabs — Widgets, Components, Globals", "Click the Components tab [Panel Tabs] in the left panel to see prebuilt patterns, then return to Widgets.",
      "click", ".elementor-component-tab",
      [".elementor-component-tab", ".elementor-component-tab", ".elementor-component-tab"],
      ["Widgets", "Components", "Globals"], "Widgets holds blocks; Components holds patterns; Globals holds site styles."),
    el1Step("globals", i++, "Panel Tabs — Globals", "Click the Globals tab [Globals Tab] to see site-wide colors and fonts shared by every widget.",
      "click", ".elementor-component-tab",
      [".elementor-component-tab"], ["Globals"], "Rebrand once here instead of widget by widget."),
    el1Step("search", i++, "Panel Search — Find Widgets", "Type Heading in the Search Widget box [Search Box], confirm the grid filters, then clear it.",
      "click", "#elementor-panel-elements-search-input",
      ["#elementor-panel-elements-search-input"], ["Search Box"], "Fastest way to find any widget by name."),
    el1Step("grid", i++, "Widget Grid — Atomic Elements", "Look at the Atomic Elements grid [Widget Grid]: Div block, Flexbox, Tabs, Heading, Image, Paragraph, SVG, Button, YouTube, Divider, Video. Drag any tile onto the canvas.",
      "screenshot", undefined, [".elementor-element-wrapper", "#elementor-panel-elements-wrapper"], ["Widget Grid"], "Every content block starts as a dragged tile."),
    el1Step("canvas", i++, "Visual Canvas", "Look at the live preview [Visual Canvas] filling the editor. Click any text or image to edit it in place.",
      "screenshot", undefined, ["#elementor-preview-iframe"], ["Visual Canvas"], "What you see here is exactly what visitors get."),
  ];
  return { steps, nextIndex: i };
};

// ---------------------------------------------------------------------------
// Stability: editor fully loaded, no spinners, iframe ready. Mirrors the
// run-scan settlePage Elementor branch (loader overlay is unreliable — it
// stays display:block after load — so gate on tiles + iframe instead).
// ---------------------------------------------------------------------------

export async function waitForEl1Stable(page: Page): Promise<void> {
  try {
    await page.waitForFunction(
      () => document.querySelectorAll(".elementor-element-wrapper").length > 5,
      { timeout: 15000 },
    ).catch(() => undefined);
    const frameEl = await page.$("#elementor-preview-iframe");
    if (frameEl) {
      const frame = await frameEl.contentFrame().catch(() => null);
      if (frame) {
        await frame.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => undefined);
      }
    }
    await page.waitForTimeout(800);
  } catch {
    // Non-fatal: capture proceeds; visual review judges the result.
  }
}

// ---------------------------------------------------------------------------
// Annotation: one fixed box per step (+3 boxes for devices). Flat evaluate
// only — nested named functions get __name-wrapped and throw in-browser.
// ---------------------------------------------------------------------------

/** Interactive setup per step (run before annotate). Clicks tabs / types. */
export async function prepareEl1Step(page: Page, stepKey: string): Promise<void> {
  try {
    if (stepKey === "tabs") {
      await page.click(".elementor-component-tab:has-text('Components')");
      await page.waitForTimeout(500);
    } else if (stepKey === "globals") {
      await page.click(".elementor-component-tab:has-text('Globals')");
      await page.waitForTimeout(500);
    } else if (stepKey === "search") {
      await page.click(".elementor-component-tab:has-text('Widgets')");
      await page.waitForTimeout(300);
      await page.fill("#elementor-panel-elements-search-input", "Heading");
      await page.waitForTimeout(500);
    }
  } catch {
    // Non-fatal: annotation records what is actually visible.
  }
}

/** Restore neutral state after capture (tabs back, search cleared). */
export async function restoreEl1Step(page: Page, stepKey: string): Promise<void> {
  try {
    if (stepKey === "tabs" || stepKey === "globals") {
      await page.click(".elementor-component-tab:has-text('Widgets')");
      await page.waitForTimeout(300);
    } else if (stepKey === "search") {
      await page.fill("#elementor-panel-elements-search-input", "");
      await page.waitForTimeout(300);
    }
  } catch {
    // Non-fatal.
  }
}

export interface El1AnnotationResult {
  count: number;
  labels: string[];
}

/** Per-step target definitions: CSS-only selectors (querySelectorAll cannot
 * use Playwright :has-text) plus optional visible-text match per selector. */
const EL1_TARGETS: Record<string, { selectors: string[]; texts: Array<string | null>; labels: string[] }> = {
  menu: { selectors: ["header button[aria-label*='Menu' i]"], texts: [null], labels: ["Main Menu"] },
  add: { selectors: ["header button[aria-label='Add Element']"], texts: [null], labels: ["Add Element"] },
  history: { selectors: ["header button[aria-label='History']"], texts: [null], labels: ["History"] },
  switcher: { selectors: ["header button"], texts: ["Home"], labels: ["Document Switcher"] },
  devices: {
    selectors: [
      "header button[aria-label='Desktop']",
      "header button[aria-label*='Tablet Portrait' i]",
      "header button[aria-label*='Mobile Portrait' i]",
    ],
    texts: [null, null, null],
    labels: ["Desktop", "Tablet", "Mobile"],
  },
  preview: { selectors: ["header button[aria-label='Preview Changes']"], texts: [null], labels: ["Preview Changes"] },
  publish: { selectors: ["header button"], texts: ["Publish"], labels: ["Publish"] },
  tabs: {
    selectors: [".elementor-component-tab", ".elementor-component-tab", ".elementor-component-tab"],
    texts: ["Widgets", "Components", "Globals"],
    labels: ["Widgets", "Components", "Globals"],
  },
  globals: { selectors: [".elementor-component-tab"], texts: ["Globals"], labels: ["Globals"] },
  search: { selectors: ["#elementor-panel-elements-search-input"], texts: [null], labels: ["Search Box"] },
  grid: {
    selectors: [".elementor-element-wrapper", "#elementor-panel-elements-wrapper"],
    texts: ["Heading", null],
    labels: ["Widget Grid"],
  },
  canvas: { selectors: ["#elementor-preview-iframe"], texts: [null], labels: ["Visual Canvas"] },
};

export async function annotateEl1Step(page: Page, stepKey: string): Promise<El1AnnotationResult> {
  const target = EL1_TARGETS[stepKey];
  if (!target) throw new Error(`section-3-elementor-1: unknown step "${stepKey}"`);
  return page.evaluate(
    ({ selectors, texts, labels }) => {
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
        const badge = document.createElement("div");
        badge.className = "guidebook-annotation-badge";
        badge.setAttribute(
          "style",
          "position:fixed;" +
            "top:" + Math.max(4, Math.min(Math.round(r.bottom - 15), vh - 34)) + "px;" +
            "left:" + Math.max(4, Math.min(Math.round(r.right - 15), vw - 34)) + "px;" +
            "width:30px;height:30px;background-color:#e11d48;color:#ffffff;" +
            "font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;" +
            "font-size:16px;font-weight:800;line-height:30px;text-align:center;border-radius:50%;" +
            "box-shadow:0 0 0 2.5px #ffffff, 0 3px 10px rgba(0, 0, 0, 0.45);" +
            "pointer-events:none;z-index:1000000;display:flex;align-items:center;justify-content:center;",
        );
        badge.textContent = `${drawn.length + 1}`;
        document.body.appendChild(badge);
        drawn.push(labels[Math.min(s, labels.length - 1)]);
        drawnRects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
      }
      return { count: drawn.length, labels: drawn };
    },
    { selectors: target.selectors, texts: target.texts, labels: target.labels },
  );
}

/**
 * Section overview capture: viewport PNG with PII masking + retry fallback.
 */
export async function captureEl1Screenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
  try {
    return await page.screenshot({
      type: "png",
      fullPage: false,
      animations: "disabled",
      ...(mask && mask.length > 0 ? { mask, maskColor: "#64748b" } : {}),
      timeout: 8000,
    });
  } catch {
    try {
      return await page.screenshot({ type: "png", fullPage: false, animations: "disabled", timeout: 6000 });
    } catch {
      return null;
    }
  }
}

export interface El1RenderArgs {
  domain: string;
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

/**
 * Renders the Editor overview (provisional "## 4." + Figure "4.N" labels).
 */
export function renderEditorOverview(args: El1RenderArgs): string {
  const { domain, steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 4. Elementor Editor Overview\n\n`;
  md += `You are inside Elementor on ${domain}. This tour names every control: top bar, left panel, and canvas.\n\n`;
  const keys = ["menu", "add", "history", "switcher", "devices", "preview", "publish", "tabs", "globals", "search", "grid", "canvas"];
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el1-${keys[i]}`);
    const label = step?.step.labels?.join(" + ") || keys[i];
    md += `### 4.${i + 1} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, `4.${i + 1}`) || missingNote;
  }
  return md;
}

export const el1Section: SectionModule = {
  id: "section-3-elementor-1",
  title: "Elementor Editor Overview",
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildEl1Steps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isEl1Step(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isEl1Step(s.step));
  },
};
