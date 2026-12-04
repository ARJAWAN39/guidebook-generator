import { browserHeadless } from "../scans/config";
import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";
import { waitForEl1Stable, waitForEl1Progress } from "./section-3-elementor-1";
import { allowHeroVideo } from "./section-3-entry";
import { closeFloatingStructurePanel } from "./editor-recovery";

/**
 * Section 3 Elementor 11 — Responsive Mode Switcher
 * (section-3-elementor-11.ts).
 *
 * Owns the top-bar device preview icons only: Desktop, Tablet, Mobile.
 * Moved out of section-3-elementor-1 so each guidebook topic has exactly
 * one file. Mirrors the el10 pattern: builders, matchers,
 * prepare/annotate/capture/restore, render, section module,
 * capture-section CLI. No new frameworks.
 *
 * Selectors verified against the LIVE gx.site editor (Elementor MUI top-bar
 * UI): device labels "Desktop" / "Tablet Portrait (up to 1024px)" /
 * "Mobile Portrait (up to 767px)".
 */

export const EL11_SECTION_TITLE = "7. Responsive Mode Switcher";

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

/** Section membership: responsive-switcher steps only (id prefix, else title). */
export function isEl11Step(step: PlanStep): boolean {
  if (step.id.startsWith("el11-")) return true;
  const h = identityHaystack(step);
  if (/wp-login|visit site|view site|live public website|edit\.php|upload\.php|nav-menus|editor overview|el1-|el2-|el3-|el4-|el5-|el6-|el7-|el8-|el9-|el10-/i.test(h)) return false;
  return /responsive.*(preview|icons|switcher)|desktop.*tablet.*mobile|device.*preview/i.test(`${step.title} ${step.sectionTitle}`);
}

// ---------------------------------------------------------------------------
// Step builders. One step = one user action. figureCaption renumbered later.
// ---------------------------------------------------------------------------

function el11Step(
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
    id: `el11-${id}`,
    stepNumber,
    sectionTitle: EL11_SECTION_TITLE,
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

export const buildEl11Steps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps = [
    el11Step("devices", i++, "Top Bar — Responsive Preview Icons", "Look at the three device icons [Responsive Icons] in the top bar. Desktop shows the full site. Click Tablet to preview about 768px wide, then Mobile to preview about 375px — most visitors browse on phones, so always check Mobile for broken lines and off-center buttons. Fixes made while in Mobile view do not disturb the desktop layout. Click Publish when ready to save.",
      "screenshot", undefined, [
        "header button[aria-label='Desktop']",
        "header button[aria-label*='Tablet Portrait' i]",
        "header button[aria-label*='Mobile Portrait' i]",
      ], ["Desktop", "Tablet", "Mobile"], "Always check Mobile before publishing."),
  ];
  return { steps, nextIndex: i };
};

export interface El11AnnotationResult {
  count: number;
  labels: string[];
}

/** Interactive setup per step (run before annotate). Stabilizes the editor;
 * the devices step needs no further setup. Fail-closed: reload once and
 * throw if the editor never loads, so the step is excluded instead of
 * shooting a spinner. */
export async function prepareEl11Step(page: Page, stepKey: string): Promise<void> {
  let loaded = await waitForEl1Stable(page);
  if (!loaded) {
    process.stdout.write(`[section-3-elementor-11:prepare:${stepKey}] editor not loaded, reloading once\n`);
    await page.reload({ waitUntil: "commit", timeout: 15000 }).catch(() => undefined);
    loaded = await waitForEl1Stable(page);
  }
  if (!loaded) {
    const prog = await waitForEl1Progress(page);
    if (!prog.loaded) {
      throw new Error(`section-3-elementor-11:prepare:${stepKey}: editor failed to load (trend ${prog.trend})`);
    }
  }
  await closeFloatingStructurePanel(page, `el11:${stepKey}`);
  // Preview canvas shows behind panels: let the hero video through so it
  // paints instead of staying grey.
  await allowHeroVideo(page);
  // Classic Elementor keeps #e-responsive-bar-switcher in the DOM even when closed
  // (slid above the viewport at top < 0). Check rect.top >= 0 before assuming it's open.
  const classicToggle = page.locator("#elementor-panel-footer-responsive").first();
  const barInViewport = await page
    .evaluate(() => {
      const bar = document.querySelector("#e-responsive-bar-switcher") as HTMLElement | null;
      if (!bar) return false;
      const cs = window.getComputedStyle(bar);
      const r = bar.getBoundingClientRect();
      return cs.display !== "none" && cs.visibility !== "hidden" && r.top >= 0 && r.height >= 12 && r.width > 20;
    })
    .catch(() => false);
  if ((await classicToggle.isVisible({ timeout: 1000 }).catch(() => false)) && !barInViewport) {
    await classicToggle.click({ timeout: 3000 }).catch(() => undefined);
    await page.waitForTimeout(600);
  }
  void stepKey;
}

/** Restore neutral state after capture (close Classic responsive bar if opened). */
export async function restoreEl11Step(page: Page, stepKey: string): Promise<void> {
  const closeBtn = page.locator("#e-responsive-bar__close-button").first();
  if (await closeBtn.isVisible({ timeout: 800 }).catch(() => false)) {
    await closeBtn.click({ timeout: 2000 }).catch(() => undefined);
    await page.waitForTimeout(300);
  }
  void stepKey;
}

/** Per-step target definitions: CSS-only selectors (querySelectorAll cannot
 * use Playwright :has-text) plus optional visible-text match per selector. */
const EL11_TARGETS: Record<string, { selectors: string[]; texts: Array<string | null>; labels: string[] }> = {
  devices: {
    selectors: [
      "header button[aria-label='Desktop']",
      "header button[aria-label*='Tablet Portrait' i]",
      "header button[aria-label*='Mobile Portrait' i]",
      "#elementor-panel-footer-responsive",
      ".elementor-panel-footer-tool#elementor-panel-footer-responsive",
      "button[aria-label*='Responsive' i]",
      ".eicon-device-desktop, .eicon-device-tablet, .eicon-device-mobile",
      ".eicon-responsive-mode",
    ],
    texts: [null, null, null, null, null, null, null, null],
    labels: ["Desktop", "Tablet", "Mobile"],
  },
};

/**
 * Section 11 owns its annotation: red outline box + straight pointer arrow
 * per matched target. Flat evaluate only — nested named functions get
 * __name-wrapped and throw in the browser.
 */
export async function annotateEl11Step(page: Page, stepKey: string): Promise<El11AnnotationResult> {
  const target = EL11_TARGETS[stepKey];
  if (!target) throw new Error(`section-3-elementor-11: unknown step "${stepKey}"`);
  return page.evaluate(
    ({ selectors, texts, labels }) => {
      const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
      for (let i = 0; i < existing.length; i++) existing[i].remove();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const drawn: string[] = [];
      // One group box only: collect the first visible match per icon, then
      // box their union — three side-by-side boxes stab arrows into each
      // other and render as tangled lines.
      const hits: Array<{ left: number; top: number; right: number; bottom: number; s: number }> = [];
      // 1. Classic Elementor open responsive bar: must be inside viewport (top >= 0), not slid off-screen
      const classicBar = document.querySelector("#e-responsive-bar-switcher") as HTMLElement | null;
      if (classicBar) {
        const cs = window.getComputedStyle(classicBar);
        const cr = classicBar.getBoundingClientRect();
        if (cs.display !== "none" && cs.visibility !== "hidden" && cr.top >= 0 && cr.width > 20 && cr.height > 12) {
          hits.push({ left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom, s: -1 });
        }
      }
      if (hits.length === 0) {
        for (let s = 0; s < selectors.length; s++) {
          const els = document.querySelectorAll(selectors[s]);
          for (let e = 0; e < els.length; e++) {
            const h = els[e] as HTMLElement;
            const style = window.getComputedStyle(h);
            if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
            const r = h.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const want = texts[s];
            if (want && (h.innerText || "").indexOf(want) === -1) continue;
            hits.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, s });
            break;
          }
        }
      }
      let activeHits = hits.filter((h) => h.s === -1);
      if (activeHits.length === 0) {
        activeHits = hits.filter((h) => h.s < 3);
      }
      if (activeHits.length === 0 && hits.length > 0) {
        // Fallback: single closest button only (never union bottom-bar + top-bar across the viewport)
        activeHits = [hits[0]];
      }
      if (activeHits.length === 0) {
        return { count: 0, labels: drawn };
      }
      let ux1 = activeHits[0].left;
      let uy1 = activeHits[0].top;
      let ux2 = activeHits[0].right;
      let uy2 = activeHits[0].bottom;
      for (let i = 1; i < activeHits.length; i++) {
        if (activeHits[i].left < ux1) ux1 = activeHits[i].left;
        if (activeHits[i].top < uy1) uy1 = activeHits[i].top;
        if (activeHits[i].right > ux2) ux2 = activeHits[i].right;
        if (activeHits[i].bottom > uy2) uy2 = activeHits[i].bottom;
      }
      if (activeHits[0].s === -1) {
        drawn.push("Desktop", "Tablet", "Mobile");
      } else {
        for (let i = 0; i < activeHits.length; i++) {
          const lbl = labels[Math.min(activeHits[i].s, labels.length - 1)];
          if (drawn.indexOf(lbl) === -1) drawn.push(lbl);
        }
      }
      {
        const r = { left: ux1, top: uy1, width: ux2 - ux1, height: uy2 - uy1, right: ux2, bottom: uy2 };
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
      }
      return { count: 1, labels: drawn };
    },
    { selectors: target.selectors, texts: target.texts, labels: target.labels },
  );
}

/**
 * Responsive switcher capture: viewport PNG with PII masking + retry fallback.
 */
export async function captureEl11Screenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
  // Editor pages are heavy on cold load: generous timeouts, then a settled retry.
  const attempts = [15000, 10000, 8000];
  let lastError = "";
  for (let i = 0; i < attempts.length; i++) {
    try {
      return await page.screenshot({
        type: "png",
        fullPage: false,
        animations: "disabled",
        ...(mask && mask.length > 0 ? { mask, maskColor: "#64748b" } : {}),
        timeout: attempts[i],
      });
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      // Long drain before retry: screenshot IPC timeouts strike when the
      // renderer is pegged (cold editor + software rasterizer). Give it 5s
      // to unstick instead of burning the next attempt immediately.
      await page.waitForTimeout(5000).catch(() => undefined);
    }
  }
  process.stdout.write(`[section-3-elementor-11:capture] all capture attempts failed${lastError ? `: ${lastError.slice(0, 300)}` : ""}\n`);
  return null;
}

export interface El11RenderArgs {
  domain: string;
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

/**
 * Renders the responsive switcher as ### subsections (numbering left to the
 * guidebook sanitizer — no hardcoded ## to collide).
 */
export function renderResponsiveSwitcher(args: El11RenderArgs): string {
  const { steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 7. Responsive Mode Switcher (Desktop / Tablet / Mobile)\n\n`;
  md += `The top-bar device icons preview the page at each width. Always check Mobile before publishing.\n\n`;
  const keys = ["devices"];
  // Figure numbers continue the previous section (el2 ended at 6.4).
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el11-${keys[i]}`);
    const label = step?.step.labels?.join(" + ") || keys[i];
    md += `### 7.1 ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, `7.1`) || missingNote;
  }
  return md;
}

export const el11Section: SectionModule = {
  id: "section-3-elementor-11",
  title: "Responsive Switcher",
  guideTitle: "7. Responsive Mode Switcher",
  tocLine: `- [7. Responsive Mode Switcher](#7-responsive-mode-switcher)`,
  takes: [{ key: "steps", slot: "el11", match: (s) => isEl11Step(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderResponsiveSwitcher({
      domain: ctx.domain,
      steps: taken.steps,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildEl11Steps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isEl11Step(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isEl11Step(s.step));
  },
};

// ---------------------------------------------------------------------------
// CLI: `capture-section responsive`. Runs ONLY this section: one browser, one editor
// page load, then prepare → annotate → capture → restore per step. No login
// when a saved session exists (WP_STORAGE_STATE, default .cache/), no other
// sections, no synthesis. Usage:
//   npx tsx lib/sections/section-3-elementor-11.ts responsive [editor-url]
// Env: WP_URL, WP_USER, WP_PASS (first run only), WP_STORAGE_STATE,
//      EL11_EDITOR_URL, EL11_OUT_DIR (default docs/screenshots/section-3-elementor-11).
// ---------------------------------------------------------------------------

const EL11_STEP_KEYS = [
  "devices",
];

async function captureSectionEl11(): Promise<void> {
  const started = Date.now();
  const since = (t: number): string => `${Date.now() - t}ms`;
  const { chromium } = await import("playwright");
  const fs = await import("node:fs");
  const path = await import("node:path");
  const outDir = process.env.EL11_OUT_DIR || "docs/screenshots/section-3-elementor-11";
  fs.mkdirSync(outDir, { recursive: true });
  const tBrowser = Date.now();
  const browser = await chromium.launch({
    headless: browserHeadless(),
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  });
  const sessionPath =
    process.env.WP_STORAGE_STATE || path.join(process.cwd(), ".cache", "wp-session.json");
  const siteUrl = (process.env.WP_URL || "https://gx.six.my").replace(/\/+$/, "");
  const newContext = async () => {
    try {
      const raw = fs.readFileSync(sessionPath, "utf-8");
      JSON.parse(raw);
      return await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        storageState: sessionPath,
      });
    } catch {
      return await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    }
  };
  const context = await newContext();
  const page = await context.newPage();
  const loggedIn = async (): Promise<boolean> => {
    await page.goto(`${siteUrl}/wp-admin/`, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => undefined);
    return !page.url().includes("wp-login");
  };
  if (!(await loggedIn())) {
    const username = process.env.WP_USER;
    const password = process.env.WP_PASS;
    if (!username || !password) {
      await browser.close();
      console.error("Not logged in and WP_USER/WP_PASS are not set. Export them once; the session is then reused.");
      process.exit(2);
    }
    await page.goto(`${siteUrl}/wp-login.php`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.fill("#user_login", username);
    await page.fill("#user_pass", password);
    await page.click("#wp-submit");
    await page.waitForURL("**/wp-admin/**", { timeout: 30000 });
    fs.mkdirSync(path.dirname(sessionPath), { recursive: true });
    await context.storageState({ path: sessionPath });
    console.log(`stage browser-start: ok (${since(tBrowser)}, session saved)`);
  } else {
    console.log(`stage browser-start: ok (${since(tBrowser)}, reused session)`);
  }
  const editorUrl =
    process.argv[3] ||
    process.env.EL11_EDITOR_URL ||
    `${siteUrl}/wp-admin/post.php?post=287&action=elementor`;
  const tLoad = Date.now();
  await page.goto(editorUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
  await waitForEl1Stable(page);
  console.log(`stage page-load: ok (${since(tLoad)})`);
  const { steps } = buildEl11Steps(1);
  const byKey = new Map(steps.map((s) => [s.id.replace("el11-", ""), s]));
  for (let i = 0; i < EL11_STEP_KEYS.length; i++) {
    const key = EL11_STEP_KEYS[i];
    const step = byKey.get(key);
    const label = (step?.labels || []).join(" + ") || key;
    const tStep = Date.now();
    try {
      await prepareEl11Step(page, key);
      const ann = await annotateEl11Step(page, key);
      if (ann.count === 0) {
        try {
          await restoreEl11Step(page, key);
        } catch {
          // Restore best-effort on the skipped path; state stays neutral.
        }
        console.log(`step ${i + 1} ${label}: skipped (target not found) (${since(tStep)})`);
        continue;
      }
      const shot = await captureEl11Screenshot(page);
      if (!shot) throw new Error("capture returned no buffer");
      const file = path.join(outDir, `step-${i + 1}-${key}.png`);
      fs.writeFileSync(file, shot);
      await restoreEl11Step(page, key);
      console.log(`step ${i + 1} ${label}: ok (${since(tStep)})`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.log(`step ${i + 1} ${label}: failed (${detail}) (${since(tStep)})`);
    }
  }
  await browser.close();
  console.log(`total: ${since(started)}`);
}

const invokedAsCaptureSectionEl11 =
  typeof process.argv[1] === "string" && process.argv[1].endsWith("section-3-elementor-11.ts");
if (invokedAsCaptureSectionEl11) {
  const sectionArg = process.argv[2];
  if (sectionArg !== "responsive") {
    console.error("Usage: npx tsx lib/sections/section-3-elementor-11.ts responsive [editor-url]");
    process.exit(2);
  }
  captureSectionEl11().catch((error) => {
    console.error(`capture-section responsive failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
