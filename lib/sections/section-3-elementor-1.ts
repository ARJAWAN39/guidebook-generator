import type { Locator, Page } from "playwright";
import { waitForIconFonts } from "../scans/browser-guards";
import { allowHeroVideo } from "./section-3-entry";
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
  // Interface overview only: top-bar Add, Preview toggle, live canvas.
  // Panel tabs/search/grid live in section-3-elementor-10, responsive icons
  // in section-3-elementor-11, history/publish in el8/el9.
  const steps = [
    el1Step("add", i++, "Top Bar — Add Element", "Look at the + button [Add Element] at the top-left. It inserts new content without scrolling the canvas.",
      "screenshot", undefined, ["header button[aria-label='Add Element']"], ["Add Element"], "Use it to start new content from the top bar."),
    el1Step("preview", i++, "Top Bar — Preview Changes", "Look at the eye icon [Preview Changes] near the top-right. It opens the unsaved draft in a new tab.",
      "screenshot", undefined, ["header button[aria-label='Preview Changes']"], ["Preview Changes"], "Review before publishing."),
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

export async function waitForEl1Stable(page: Page): Promise<boolean> {
  const tag = "section-3-elementor-1:stability";
  // Cold editor loads are heavy: wait for full load, then content, then
  // preview-iframe content. Each wait logs on timeout (never silent) but
  // never throws here — the boolean verdict lets callers fail closed
  // (reload once, then exclude) instead of capturing a loading spinner.
  await page.waitForLoadState("load", { timeout: 25000 }).catch(() => {
    process.stdout.write(`[${tag}] page load state timed out, proceeding\n`);
  });
  let tilesOK = false;
  await page.waitForFunction(
    () => {
      const tiles = document.querySelectorAll(".elementor-element-wrapper");
      let visible = 0;
      for (let i = 0; i < tiles.length; i++) {
        const r = (tiles[i] as HTMLElement).getBoundingClientRect();
        if (r.width > 0 && r.height > 0) visible++;
      }
      return visible > 5;
    },
    { timeout: 25000 },
  ).then(() => {
    tilesOK = true;
  }).catch(() => {
    process.stdout.write(`[${tag}] widget tiles not hydrated in 25s, proceeding\n`);
  });
  await waitForIconFonts(page);
  let iframeOK = true;
  const frameEl = await page.$("#elementor-preview-iframe");
  if (frameEl) {
    const frame = await frameEl.contentFrame().catch(() => null);
    if (frame) {
      await frame.waitForLoadState("domcontentloaded", { timeout: 10000 }).catch(() => {
        process.stdout.write(`[${tag}] preview iframe not ready in 10s, proceeding\n`);
      });
      iframeOK = await frame.evaluate(() => {
        const els = document.querySelectorAll(".elementor-element, .elementor-section, [data-element_type]");
        for (let i = 0; i < els.length; i++) {
          const r = (els[i] as HTMLElement).getBoundingClientRect();
          if (r.width > 0 && r.height > 0) return true;
        }
        return (document.body?.innerText || "").replace(/\s+/g, " ").length > 200;
      }).catch(() => true);
      if (!iframeOK) {
        process.stdout.write(`[${tag}] preview iframe has no elementor content in 12s, proceeding\n`);
      }
    }
  }
  await page.waitForTimeout(1500);
  return tilesOK && iframeOK;
}

/**
 * Trend-based patience after a failed gate: distinguishes slow-but-alive
 * (DOM still hydrating → keep waiting, up to ~50s) from stuck (counts
 * frozen → fail fast). Returns the tile/frame trend for the throw message
 * so logs tell slow apart from stuck without another probe.
 * Flat evaluate only (see __name note above).
 */
export async function waitForEl1Progress(page: Page): Promise<{ loaded: boolean; trend: string }> {
  const tag = "section-3-elementor-1:progress";
  const samples: string[] = [];
  let lastTiles = -1;
  let lastFrame = false;
  for (let i = 0; i < 5; i++) {
    const snap = await page.evaluate(() => {
      let tiles = 0;
      const els = document.querySelectorAll(".elementor-element-wrapper");
      for (let k = 0; k < els.length; k++) {
        const r = (els[k] as HTMLElement).getBoundingClientRect();
        if (r.width > 0 && r.height > 0) tiles++;
      }
      let frame = false;
      try {
        const f = document.querySelector("#elementor-preview-iframe") as HTMLIFrameElement | null;
        const d = f && f.contentDocument ? f.contentDocument : null;
        if (d) {
          const es = d.querySelectorAll(".elementor-element, [data-element_type]");
          for (let k = 0; k < es.length && !frame; k++) {
            const r = (es[k] as HTMLElement).getBoundingClientRect();
            if (r.width > 0 && r.height > 0) frame = true;
          }
        }
      } catch {
        frame = false;
      }
      return { tiles, frame };
    }).catch(() => null);
    if (!snap) {
      samples.push("?");
      await page.waitForTimeout(10000).catch(() => undefined);
      continue;
    }
    samples.push(`${snap.tiles}${snap.frame ? "+f" : ""}`);
    if (snap.tiles > 5 && snap.frame) return { loaded: true, trend: samples.join("→") };
    const progressed = snap.tiles > lastTiles || (snap.frame && !lastFrame);
    process.stdout.write(`[${tag}] tiles=${snap.tiles} frame=${snap.frame} ${progressed ? "growing" : "stalled"}\n`);
    lastTiles = snap.tiles;
    lastFrame = snap.frame;
    if (!progressed && i > 0) return { loaded: false, trend: samples.join("→") };
    await page.waitForTimeout(10000).catch(() => undefined);
  }
  return { loaded: false, trend: samples.join("→") };
}

// ---------------------------------------------------------------------------
// Annotation: one fixed box + pointer arrow per step. Flat evaluate
// only — nested named functions get __name-wrapped and throw in-browser.
// ---------------------------------------------------------------------------

/** Interactive setup per step (run before annotate). Stabilizes the editor;
 * overview steps need no further setup (panel tab/search setup moved with
 * their steps to section-3-elementor-10). Fail-closed: if the editor never
 * loads (even after one reload), throw so the step is excluded instead of
 * capturing a loading spinner. */
export async function prepareEl1Step(page: Page, stepKey: string): Promise<void> {
  let loaded = await waitForEl1Stable(page);
  if (!loaded) {
    process.stdout.write(`[section-3-elementor-1:prepare:${stepKey}] editor not loaded, reloading once\n`);
    await page.reload({ waitUntil: "commit", timeout: 15000 }).catch(() => undefined);
    loaded = await waitForEl1Stable(page);
  }
  if (!loaded) {
    const prog = await waitForEl1Progress(page);
    if (!prog.loaded) {
      throw new Error(`section-3-elementor-1:prepare:${stepKey}: editor failed to load (trend ${prog.trend})`);
    }
  }
  // Every editor figure shows the preview canvas behind panels: opt the
  // hero video back in (scan guards block media) so it paints instead of
  // staying grey. Cheap after the first step (stream continues on page).
  await allowHeroVideo(page);
  if (stepKey === "canvas") {
    // Canvas figure needs the painted preview frozen: wait for first frames,
    // then pause it.
    await page.waitForFunction(() => {
      const vids = document.querySelectorAll("video");
      for (let i = 0; i < vids.length; i++) {
        const v = vids[i] as HTMLVideoElement;
        if (!v.currentSrc && !v.src) continue;
        if (v.readyState < 2 || v.videoWidth === 0) return false;
      }
      return true;
    }, undefined, { timeout: 12000 }).catch(() => {
      process.stdout.write(`[section-3-elementor-1:prepare:${stepKey}] hero video not ready in 12s, proceeding\n`);
    });
    await page.evaluate(() => {
      const vids = document.querySelectorAll("video");
      for (let i = 0; i < vids.length; i++) {
        const v = vids[i] as HTMLVideoElement;
        if (v.readyState >= 2 && !v.paused) v.pause();
      }
    }).catch(() => undefined);
  }
  void stepKey;
}

/** Restore neutral state after capture. Overview steps leave no panel state
 * behind (tab/search restores moved with their steps), so this is a no-op
 * kept for the run-scan/CLI call contract. */
export async function restoreEl1Step(page: Page, stepKey: string): Promise<void> {
  void page;
  void stepKey;
}

export interface El1AnnotationResult {
  count: number;
  labels: string[];
}

/** Per-step target definitions: CSS-only selectors (querySelectorAll cannot
 * use Playwright :has-text) plus optional visible-text match per selector. */
const EL1_TARGETS: Record<string, { selectors: string[]; texts: Array<string | null>; labels: string[]; nonEmptyText?: boolean }> = {
  add: { selectors: ["header button[aria-label='Add Element']"], texts: [null], labels: ["Add Element"] },
  preview: { selectors: ["header button[aria-label='Preview Changes']"], texts: [null], labels: ["Preview Changes"] },
  canvas: { selectors: ["#elementor-preview-iframe"], texts: [null], labels: ["Visual Canvas"] },
};

/** Canvas-only annotation via the preview frame + iframe offset. */
async function annotateEl1Canvas(page: Page): Promise<El1AnnotationResult> {
  const tag = "section-3-elementor-1:annotate:canvas";
  const frameEl = await page.$("#elementor-preview-iframe");
  const frame = frameEl ? await frameEl.contentFrame().catch(() => null) : null;
  let box: { left: number; top: number; width: number; height: number } | null = null;
  if (frame) {
    const found = await frame.evaluate(() => {
      const sels = ["[data-element_type='container']", "[data-element_type='section']"];
      const seen: Array<{ left: number; top: number; width: number; height: number; hero: boolean }> = [];
      for (let s = 0; s < sels.length; s++) {
        const els = document.querySelectorAll(sels[s]);
        for (let i = 0; i < els.length; i++) {
          const h = els[i] as HTMLElement;
          const style = window.getComputedStyle(h);
          if (style.display === "none" || style.visibility === "hidden") continue;
          const r = h.getBoundingClientRect();
          if (r.width < 200 || r.height < 150) continue;
          const hero = h.querySelector("h1, h2, h3") !== null;
          seen.push({ left: r.left, top: r.top, width: r.width, height: r.height, hero });
        }
        if (seen.length > 0) break;
      }
      if (seen.length === 0) return null;
      // Prefer the hero container (holds a heading); else the first content
      // block. Never the page-root wrapper (it would box the whole canvas).
      const heroBlock = seen.find((b) => b.hero);
      if (heroBlock && heroBlock.height < window.innerHeight * 1.5) return heroBlock;
      const content = seen.find((b) => b.height < window.innerHeight);
      return content || seen[0];
    }).catch(() => null);
    if (found) {
      const off = await page.evaluate(() => {
        const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
        if (!f) return null;
        const b = f.getBoundingClientRect();
        return { left: b.left, top: b.top };
      }).catch(() => null);
      if (off) {
        box = { left: found.left + off.left, top: found.top + off.top, width: found.width, height: found.height };
      }
    }
  }
  if (!box && frameEl) {
    const r = await frameEl.boundingBox().catch(() => null);
    if (r && r.width > 0 && r.height > 0) {
      box = { left: r.x, top: r.y, width: r.width, height: r.height };
      process.stdout.write(`[${tag}] no container found; falling back to iframe rect\n`);
    }
  }
  if (!box) {
    throw new Error(`${tag}: no canvas target resolved (Visual Canvas)`);
  }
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
  return { count: 1, labels: ["Visual Canvas"] };
}

export async function annotateEl1Step(page: Page, stepKey: string): Promise<El1AnnotationResult> {
  // Canvas step: box the first tall container in the live frame (the editable
  // unit), not the iframe chrome. Justification: the figure teaches "click
  // anything to edit" — the box must sit on content, and iframe rects include
  // browser-edge padding that misleads.
  if (stepKey === "canvas") {
    return annotateEl1Canvas(page);
  }
  const target = EL1_TARGETS[stepKey];
  if (!target) throw new Error(`section-3-elementor-1: unknown step "${stepKey}"`);
  return page.evaluate(
    ({ selectors, texts, labels, nonEmptyText }) => {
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
          if (nonEmptyText && (h.innerText || "").trim().length === 0) continue;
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
        drawn.push(labels[Math.min(s, labels.length - 1)]);
        drawnRects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
      }
      return { count: drawn.length, labels: drawn };
    },
    { selectors: target.selectors, texts: target.texts, labels: target.labels, nonEmptyText: target.nonEmptyText === true },
  );
}

/**
 * Section overview capture: viewport PNG with PII masking + retry fallback.
 */
export async function captureEl1Screenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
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
      await page.waitForTimeout(1000).catch(() => undefined);
    }
  }
  process.stdout.write(`[section-3-elementor-1:capture] all capture attempts failed${lastError ? `: ${lastError.slice(0, 300)}` : ""}\n`);
  return null;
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
  md += `You are inside Elementor on ${domain}. This chapter names every control: top bar, left panel, and canvas.\n\n`;
  const keys = ["add", "preview", "canvas"];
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
  guideTitle: "4. Elementor Editor Overview",
  tocLine: `- [4. Elementor Editor Overview](#4-elementor-editor-overview)`,
  takes: [{ key: "steps", slot: "el1", match: (s) => isEl1Step(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderEditorOverview({
      domain: ctx.domain,
      steps: taken.steps,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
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

// ---------------------------------------------------------------------------
// CLI: `capture-section el1`. Runs ONLY this section: one browser, one editor
// page load, then prepare → annotate → capture → restore per step. No login
// when a saved session exists (WP_STORAGE_STATE, default .cache/), no other
// sections, no synthesis. Usage:
//   npx tsx lib/sections/section-3-elementor-1.ts el1 [editor-url]
// Env: WP_URL, WP_USER, WP_PASS (first run only), WP_STORAGE_STATE,
//      EL1_EDITOR_URL, EL1_OUT_DIR (default docs/screenshots/section-3-elementor-1).
// ---------------------------------------------------------------------------

const EL1_STEP_KEYS = [
  "add",
  "preview",
  "canvas",
];

async function captureSectionEl1(): Promise<void> {
  const started = Date.now();
  const since = (t: number): string => `${Date.now() - t}ms`;
  const { chromium } = await import("playwright");
  const fs = await import("node:fs");
  const path = await import("node:path");
  const outDir = process.env.EL1_OUT_DIR || "docs/screenshots/section-3-elementor-1";
  fs.mkdirSync(outDir, { recursive: true });
  const tBrowser = Date.now();
  const browser = await chromium.launch({
    headless: true,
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
  let context = await newContext();
  let page = await context.newPage();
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
    process.env.EL1_EDITOR_URL ||
    `${siteUrl}/wp-admin/post.php?post=287&action=elementor`;
  const tLoad = Date.now();
  await page.goto(editorUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
  await waitForEl1Stable(page);
  console.log(`stage page-load: ok (${since(tLoad)})`);
  const { steps } = buildEl1Steps(1);
  const byKey = new Map(steps.map((s) => [s.id.replace("el1-", ""), s]));
  for (let i = 0; i < EL1_STEP_KEYS.length; i++) {
    const key = EL1_STEP_KEYS[i];
    const step = byKey.get(key);
    const label = (step?.labels || []).join(" + ") || key;
    const tStep = Date.now();
    try {
      await prepareEl1Step(page, key);
      const ann = await annotateEl1Step(page, key);
      if (ann.count === 0) {
        try {
          await restoreEl1Step(page, key);
        } catch {
          // Restore best-effort on the skipped path; state stays neutral.
        }
        console.log(`step ${i + 1} ${label}: skipped (target not found) (${since(tStep)})`);
        continue;
      }
      const shot = await captureEl1Screenshot(page);
      if (!shot) throw new Error("capture returned no buffer");
      const file = path.join(outDir, `step-${i + 1}-${key}.png`);
      fs.writeFileSync(file, shot);
      await restoreEl1Step(page, key);
      console.log(`step ${i + 1} ${label}: ok (${since(tStep)})`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.log(`step ${i + 1} ${label}: failed (${detail}) (${since(tStep)})`);
    }
  }
  await browser.close();
  console.log(`total: ${since(started)}`);
}

const invokedAsCaptureSection =
  typeof process.argv[1] === "string" && process.argv[1].endsWith("section-3-elementor-1.ts");
if (invokedAsCaptureSection) {
  const sectionArg = process.argv[2];
  if (sectionArg !== "el1") {
    console.error("Usage: npx tsx lib/sections/section-3-elementor-1.ts el1 [editor-url]");
    process.exit(2);
  }
  captureSectionEl1().catch((error) => {
    console.error(`capture-section el1 failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
