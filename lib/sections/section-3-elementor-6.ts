import type { Frame, Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";

/**
 * Section 3 Elementor 6 — Add and Remove Sections
 * (section-3-elementor-6.ts). Six figures follow one human flow: reveal the
 * canvas "+" (Add Container) toolbar handle, add a fresh container, open its
 * layout question, pick Flexbox, pick a structure tile, open
 * the widget picker, then show the Elements panel. Each figure shows the
 * element the reader must click: the prepare applies the earlier chain
 * clicks and hovers only its own target. The last restore reloads to
 * discard the unsaved adds.
 */

export const EL6_SECTION_TITLE = "11. Add and Remove Sections";

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

export function isEl6Step(step: PlanStep): boolean {
  if (step.id.startsWith("el6-")) return true;
  const h = identityHaystack(step);
  if (/wp-login|visit site|view site|live public website|edit\.php|upload\.php|nav-menus|editor overview|el1-|el2-|el3-|el4-|el5-|el7-|el8-|el9-|el10-|el11-/i.test(h)) return false;
  return /add.*(section|container)|flexbox|direction column|select your structure|drag widget|widget picker|remove.*section|delete.*section|new section/i.test(`${step.title} ${step.sectionTitle}`);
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
    el6Step("add-container", i++, "Add a Container", "Click the + tab [Add Container] at the top of the canvas to start a new container.",
      "click", ["#elementor-preview-iframe"], ["Add Container"], "An empty box appears below it."),
    el6Step("open-widget-area", i++, "Open the Widget Area", "Click the + [Widget Area] inside the empty box to choose what fills it.",
      "click", ["#elementor-preview-iframe"], ["Widget Area"], "The layout question appears next."),
    el6Step("pick-flexbox", i++, "Pick Flexbox", "Click FLEXBOX [Flexbox Layout] when asked which layout to use.",
      "click", ["#elementor-preview-iframe"], ["Flexbox Layout"], "Flexbox stacks content freely."),
    el6Step("pick-structure", i++, "Pick a Structure", "Click the tile you want [Structure Tile] under Select your structure; any layout works.",
      "click", ["#elementor-preview-iframe"], ["Structure Tile"], "Your chosen structure appears as empty columns."),
    el6Step("open-widget-picker", i++, "Open the Widget Picker", "Click the + [Widget Picker] in the new container bar to browse widgets.",
      "click", ["#elementor-preview-iframe"], ["Widget Picker"], "The Elements panel opens."),
    el6Step("show-widgets", i++, "Browse the Widgets", "Find the widget you want [Widget Tiles] in the Elements panel and drag it onto the canvas; Heading is only the example shown here. Nothing saves until Publish.",
      "click", ["#elementor-preview-iframe"], ["Widget Tiles"], "Reload throws the unsaved adds away."),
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
    // The live editor never wraps elements in ".elementor-element-wrapper"
    // (field check 2026-10-17): wait for edit mode plus real canvas
    // elements instead, else every prepare burns the full timeout.
    await page.waitForFunction(
      () => {
        const f = document.querySelector("#elementor-preview-iframe") as HTMLIFrameElement | null;
        const d = f ? f.contentDocument : null;
        if (!d) return false;
        return !!d.querySelector(".elementor-edit-mode") && d.querySelectorAll(".elementor-element").length > 5;
      },
      { timeout: 20000 },
    ).catch(() => undefined);
    await page.waitForTimeout(400);
  } catch {
    // Non-fatal.
  }
}

/** One tab, human flow: each step replays the chain only as far as it needs
 *  (later steps reuse earlier state on the warm page). Every click is verified
 *  by the next stage appearing; a missing stage fails loudly downstream. */
const EL6_ORDER = ["add-container", "open-widget-area", "pick-flexbox", "pick-structure", "open-widget-picker", "show-widgets"];

/** Bring the canvas back to the page top, where the whole el6 chain lives
 *  (the add strip sits at the extreme bottom of this same document). */
async function el6CanvasTop(page: Page, frame: Frame): Promise<void> {
  await frame.evaluate(() => {
    window.scrollTo(0, 0);
  }).catch(() => undefined);
  await page.waitForTimeout(250).catch(() => undefined);
}

/** Page-coordinate viewport bounds (what the screenshot can show). */
function el6Viewport(page: Page): { width: number; height: number } {
  const vp = page.viewportSize();
  return { width: vp?.width ?? 1280, height: vp?.height ?? 900 };
}

/** Offset of the preview iframe inside the editor page. */
async function el6FrameOffset(page: Page): Promise<{ left: number; top: number } | null> {
  return page.evaluate(() => {
    const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
    if (!f) return null;
    const r = f.getBoundingClientRect();
    return { left: r.left, top: r.top };
  }).catch(() => null);
}

/** Strictly-visible, fully-in-view box (page coordinates) of the first match
 *  inside the canvas. Strict = no display/visibility/opacity-hidden element
 *  anywhere up the tree: Elementor keeps hidden marker buttons with real
 *  rects in the DOM on some pages (field check 2026-10-17, earthenchem), and
 *  Playwright's isVisible still counts opacity:0 as visible. `freshOnly`
 *  skips elements tagged by el6MarkSeen; `scroll` brings the match into view
 *  before measuring; `tag` stamps the matched element so annotate lands on
 *  exactly the same node. Flat evaluate (no nested helpers: __name throws). */
async function el6VisibleBox(
  page: Page,
  frame: Frame,
  sel: string,
  opts?: { text?: string; freshOnly?: boolean; scroll?: boolean; tag?: string },
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  const hit = await frame.evaluate((o: { s: string; t: string; fresh: boolean; scroll: boolean; tag: string }) => {
    const els = document.querySelectorAll(o.s);
    for (let i = 0; i < els.length; i++) {
      const el = els[i] as HTMLElement;
      if (o.fresh && el.getAttribute("data-el6-seen") === "1") continue;
      if (o.t && ((el.textContent || "").trim()).toLowerCase().indexOf(o.t.toLowerCase()) === -1) continue;
      let hidden = false;
      let cur: HTMLElement | null = el;
      for (let k = 0; k < 6 && cur; k++) {
        const cs = window.getComputedStyle(cur);
        if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) { hidden = true; break; }
        cur = cur.parentElement;
      }
      if (hidden) continue;
      if (o.scroll) el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      if (o.tag) el.setAttribute("data-el6-target", o.tag);
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }
    return null;
  }, { s: sel, t: opts?.text || "", fresh: !!opts?.freshOnly, scroll: !!opts?.scroll, tag: opts?.tag || "" }).catch(() => null);
  if (!hit) return null;
  const off = await el6FrameOffset(page);
  if (!off) return null;
  const box = { x: hit.x + off.left, y: hit.y + off.top, width: hit.width, height: hit.height };
  const vp = el6Viewport(page);
  if (box.y < 0 || box.y + box.height > vp.height) return null;
  return box;
}

/** Strictly-visible, in-view boxes of up to `limit` matches (page coords).
 *  `skipIn` skips matches inside those ancestors (e.g. the header, where a
 *  fresh demo container would land in the wrong place). */
async function el6VisibleBoxes(
  page: Page,
  frame: Frame,
  sel: string,
  limit: number,
  skipIn?: string,
): Promise<{ x: number; y: number; width: number; height: number }[]> {
  const hits = await frame.evaluate((o: { s: string; n: number; skip: string }) => {
    const out: { x: number; y: number; width: number; height: number }[] = [];
    const els = document.querySelectorAll(o.s);
    for (let i = 0; i < els.length && out.length < o.n; i++) {
      const el = els[i] as HTMLElement;
      if (o.skip && el.closest(o.skip)) continue;
      let hidden = false;
      let cur: HTMLElement | null = el;
      for (let k = 0; k < 6 && cur; k++) {
        const cs = window.getComputedStyle(cur);
        if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) { hidden = true; break; }
        cur = cur.parentElement;
      }
      if (hidden) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      out.push({ x: r.x, y: r.y, width: r.width, height: r.height });
    }
    return out;
  }, { s: sel, n: limit, skip: skipIn || "" }).catch(() => [] as { x: number; y: number; width: number; height: number }[]);
  const off = await el6FrameOffset(page);
  if (!off) return [] as { x: number; y: number; width: number; height: number }[];
  const vp = el6Viewport(page);
  const boxes: { x: number; y: number; width: number; height: number }[] = [];
  for (let i = 0; i < hits.length; i++) {
    const box = { x: hits[i].x + off.left, y: hits[i].y + off.top, width: hits[i].width, height: hits[i].height };
    if (box.y < 0 || box.y + box.height > vp.height) continue;
    boxes.push(box);
  }
  return boxes;
}

/** Hover a box with the real mouse — locator.hover() times out on the
 *  editor's animated overlay handles. */
async function el6HoverAt(page: Page, b: { x: number; y: number; width: number; height: number }): Promise<void> {
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 }).catch(() => undefined);
  await page.waitForTimeout(400).catch(() => undefined);
}

/** Move + press at a box, then give the editor a beat to react. */
async function el6ClickAt(page: Page, b: { x: number; y: number; width: number; height: number }): Promise<void> {
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 }).catch(() => undefined);
  await page.waitForTimeout(250).catch(() => undefined);
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForTimeout(800).catch(() => undefined);
}

const EL6_ADD_HANDLE =
  'li.elementor-editor-element-setting.elementor-editor-element-add[title="Add Container"], li.elementor-editor-element-setting.elementor-editor-element-add[aria-label="Add Container"]';
const EL6_QUICK_ADD = 'button.elementor-add-section-area-button.elementor-add-section-button[aria-label="Add New Container"]';
const EL6_FLEX_BUTTON = "button.flex-preset-button";
const EL6_FLEX_TEXT = "Flexbox";
const EL6_STRUCTURE_TEXT = "Direction Column";
const EL6_FIRST_ADD = "div.elementor-first-add > div.elementor-icon.eicon-plus";

/** The element each step acts on: used to ensure the target exists and, as
 *  the annotate fallback, to box it when the prepare's stamp is gone. */
const EL6_TARGETS: Record<string, { sel: string; text?: string; freshOnly?: boolean }> = {
  "add-container": { sel: EL6_ADD_HANDLE },
  "open-widget-area": { sel: EL6_QUICK_ADD },
  "pick-flexbox": { sel: EL6_FLEX_BUTTON, text: EL6_FLEX_TEXT },
  "pick-structure": { sel: "button.e-con-preset", text: EL6_STRUCTURE_TEXT },
  "open-widget-picker": { sel: EL6_FIRST_ADD, freshOnly: true },
};

/** Hover candidate container hosts (empty containers first) until the
 *  toolbar "+" (Add Container) handle becomes strictly visible. Returns the
 *  handle box; the mouse ends over the host, so callers hover/click the
 *  handle themselves. More than one host is tried because which container
 *  reveals a usable toolbar differs per page (field check 2026-10-17). */
async function el6RevealAddHandle(
  page: Page,
  frame: Frame,
  tag = "",
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  const hosts = await el6VisibleBoxes(page, frame, ".elementor-element.e-con.e-empty", 3);
  const fallbacks = await el6VisibleBoxes(page, frame, ".elementor-element.e-con", 4, "header,footer,.elementor-location-header,.elementor-location-footer");
  for (let i = 0; i < fallbacks.length; i++) {
    let dup = false;
    for (let k = 0; k < hosts.length; k++) {
      if (Math.abs(hosts[k].x - fallbacks[i].x) < 4 && Math.abs(hosts[k].y - fallbacks[i].y) < 4) { dup = true; break; }
    }
    if (!dup) hosts.push(fallbacks[i]);
  }
  for (let h = 0; h < hosts.length; h++) {
    await page.mouse.move(hosts[h].x + hosts[h].width / 2, hosts[h].y + Math.min(60, hosts[h].height / 2), { steps: 5 }).catch(() => undefined);
    await page.waitForTimeout(450).catch(() => undefined);
    for (let i = 0; i < 8; i++) {
      const box = await el6VisibleBox(page, frame, EL6_ADD_HANDLE, { tag });
      if (box) return box;
      await page.waitForTimeout(250).catch(() => undefined);
    }
  }
  return null;
}

/** Tag the elements that exist right now so later-created ones (the fresh
 *  container's quick-add row, the new structure's "+" icons) can be told
 *  apart from the page's own saved markers. */
async function el6MarkSeen(page: Page, frame: Frame, sel: string): Promise<void> {
  await frame.evaluate((s: string) => {
    const els = document.querySelectorAll(s);
    for (let i = 0; i < els.length; i++) (els[i] as HTMLElement).setAttribute("data-el6-seen", "1");
  }, sel).catch(() => undefined);
}

/** Ensure the fresh container the middle of the chain works in exists: click
 *  the revealed Add Container handle and wait for a NEW quick-add button the
 *  page did not have before the click (verified, not guessed). `tag` stamps
 *  the returned node for the annotate step; it is only set when this helper
 *  is the step's own target (not when called mid-chain by another ensure). */
async function el6EnsureFreshContainer(
  page: Page,
  frame: Frame,
  stepKey: string,
  tag = "",
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  // Mark the saved "+" placeholders and quick-add buttons before anything
  // new is created, so only the fresh container's row reads as new later.
  await el6MarkSeen(page, frame, EL6_QUICK_ADD);
  await el6MarkSeen(page, frame, EL6_FIRST_ADD);
  let quick = await el6VisibleBox(page, frame, EL6_QUICK_ADD, { tag });
  for (let attempt = 0; attempt < 3 && !quick; attempt++) {
    const handle = await el6RevealAddHandle(page, frame);
    if (!handle) break;
    await el6ClickAt(page, handle);
    for (let i = 0; i < 8 && !quick; i++) {
      quick = await el6VisibleBox(page, frame, EL6_QUICK_ADD, { freshOnly: true, scroll: true, tag });
      if (!quick) await page.waitForTimeout(350).catch(() => undefined);
    }
  }
  if (!quick) process.stdout.write(`[section-3-elementor-6:prepare:${stepKey}] no fresh container appeared after clicking the Add Container handle\n`);
  return quick;
}

/** Ensure the layout question (Flexbox/Grid) is open; return the Flexbox tile. */
async function el6EnsureLayoutDialog(
  page: Page,
  frame: Frame,
  stepKey: string,
  tag = "",
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  let flex = await el6VisibleBox(page, frame, EL6_FLEX_BUTTON, { text: EL6_FLEX_TEXT, tag });
  if (flex) return flex;
  const quick = await el6EnsureFreshContainer(page, frame, stepKey);
  if (!quick) return null;
  await el6ClickAt(page, quick);
  for (let i = 0; i < 8 && !flex; i++) {
    flex = await el6VisibleBox(page, frame, EL6_FLEX_BUTTON, { text: EL6_FLEX_TEXT, tag });
    if (!flex) await page.waitForTimeout(350).catch(() => undefined);
  }
  if (!flex) process.stdout.write(`[section-3-elementor-6:prepare:${stepKey}] layout question did not open\n`);
  return flex;
}

/** Ensure the structure tiles are open; return the Direction Column tile
 *  (the demo choice - the guide text tells readers any structure works). */
async function el6EnsureStructureTiles(
  page: Page,
  frame: Frame,
  stepKey: string,
  tag = "",
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  let tile = await el6VisibleBox(page, frame, "button.e-con-preset", { text: EL6_STRUCTURE_TEXT, tag });
  if (tile) return tile;
  const flex = await el6EnsureLayoutDialog(page, frame, stepKey);
  if (!flex) return null;
  await el6ClickAt(page, flex);
  for (let i = 0; i < 8 && !tile; i++) {
    tile = await el6VisibleBox(page, frame, "button.e-con-preset", { text: EL6_STRUCTURE_TEXT, tag });
    if (!tile) await page.waitForTimeout(350).catch(() => undefined);
  }
  if (!tile) process.stdout.write(`[section-3-elementor-6:prepare:${stepKey}] structure tiles did not open\n`);
  return tile;
}

/** Ensure a NEW column exists (created by picking the structure now, so the
 *  figure never boxes a saved page's own "+" placeholder); return its "+". */
async function el6EnsureFreshStructure(
  page: Page,
  frame: Frame,
  stepKey: string,
  tag = "",
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  let add = await el6VisibleBox(page, frame, EL6_FIRST_ADD, { freshOnly: true, scroll: true, tag });
  if (add) return add;
  const tile = await el6EnsureStructureTiles(page, frame, stepKey);
  if (!tile) return null;
  await el6MarkSeen(page, frame, EL6_FIRST_ADD);
  await el6ClickAt(page, tile);
  for (let i = 0; i < 8 && !add; i++) {
    add = await el6VisibleBox(page, frame, EL6_FIRST_ADD, { freshOnly: true, scroll: true, tag });
    if (!add) await page.waitForTimeout(350).catch(() => undefined);
  }
  if (!add) process.stdout.write(`[section-3-elementor-6:prepare:${stepKey}] the new column "+" never appeared\n`);
  return add;
}

/** Each figure shows the element the reader must click, highlighted in its
 *  natural state. Every step verifies its own target exists (building the
 *  earlier chain state only when it is missing) and then hovers/clicks
 *  exactly that element - no guessing how far the flow already is (field
 *  check 2026-10-17: a page with its own hidden marker buttons fooled the
 *  old stage reader, so steps 2-4 captured no target). */
export async function prepareEl6Step(page: Page, stepKey: string): Promise<void> {
  await waitForEl6Stable(page);
  try {
    const frame = await editorFrame(page);
    if (!frame) return;
    const idx = EL6_ORDER.indexOf(stepKey);
    if (idx === -1) return;
    if (stepKey !== "show-widgets") await el6CanvasTop(page, frame);

    switch (stepKey) {
      case "add-container": {
        // Reveal the container toolbar and hover its "+" (Add Container)
        // handle. The click that adds the fresh container happens in the
        // next step's prepare.
        const handle = await el6RevealAddHandle(page, frame, stepKey);
        if (handle) await el6HoverAt(page, handle);
        else process.stdout.write("[section-3-elementor-6:prepare:add-container] Add Container handle never appeared\n");
        break;
      }
      case "open-widget-area": {
        const b = await el6EnsureFreshContainer(page, frame, stepKey, stepKey);
        if (b) await el6HoverAt(page, b);
        break;
      }
      case "pick-flexbox": {
        const b = await el6EnsureLayoutDialog(page, frame, stepKey, stepKey);
        if (b) await el6HoverAt(page, b);
        break;
      }
      case "pick-structure": {
        const b = await el6EnsureStructureTiles(page, frame, stepKey, stepKey);
        if (b) await el6HoverAt(page, b);
        break;
      }
      case "open-widget-picker": {
        const b = await el6EnsureFreshStructure(page, frame, stepKey, stepKey);
        if (b) await el6HoverAt(page, b);
        break;
      }
      case "show-widgets": {
        // Apply the previous click (the column "+" opens the widget picker),
        // then hover the Heading tile in the side panel (main page document).
        const add = await el6EnsureFreshStructure(page, frame, stepKey, stepKey);
        if (add) await el6ClickAt(page, add);
        const tile = page.locator("#elementor-panel button.elementor-element[data-library-element-type='heading']").first();
        if (await tile.isVisible().catch(() => false)) {
          await tile.hover({ timeout: 4000 }).catch(() => undefined);
          await page.waitForTimeout(300).catch(() => undefined);
        }
        break;
      }
    }
    await page.waitForTimeout(500).catch(() => undefined);
  } catch {
    // Non-fatal.
  }
}

/** Escape closes pickers; only the last step reloads to discard the adds. */
export async function restoreEl6Step(page: Page, stepKey: string): Promise<void> {
  try {
    await page.keyboard.press("Escape").catch(() => undefined);
    if (stepKey === "show-widgets") {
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
    "add-container": "Add Container",
    "open-widget-area": "Widget Area",
    "pick-flexbox": "Flexbox Layout",
    // Demo clicks the first tile (Direction Column); guide text says any works.
    "pick-structure": "Structure Tile",
    "open-widget-picker": "Widget Picker",
    "show-widgets": "Widget Tiles",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-3-elementor-6: unknown step "${stepKey}"`);
  // Box what the step acts on: the same text targets prepare clicks.
  const frame = await editorFrame(page);
  let box: { left: number; top: number; width: number; height: number } | null = null;

  if (stepKey === "show-widgets") {
    const tile = page.locator("#elementor-panel button.elementor-element[data-library-element-type='heading']").first();
    if (await tile.isVisible().catch(() => false)) {
      const b = await tile.boundingBox();
      if (b) box = { left: b.x, top: b.y, width: b.width, height: b.height };
    }
  } else if (frame) {
    const target = EL6_TARGETS[stepKey];
    if (target) {
      // The prepare stamped the exact node it hovered; prefer that so the
      // box can never land on a different (e.g. saved-page) element. Fall
      // back to the same selection rules if a re-render lost the stamp.
      let b = await el6VisibleBox(page, frame, `[data-el6-target="${stepKey}"]`);
      if (!b) b = await el6VisibleBox(page, frame, target.sel, { text: target.text, freshOnly: target.freshOnly });
      if (b) box = { left: b.x, top: b.y, width: b.width, height: b.height };
    }
  }
  if (!box) return { count: 0, labels: [] };
  // A box fully outside the viewport would photograph as "no annotation":
  // fail loudly instead so the step records a reason.
  const vp = page.viewportSize();
  const vw0 = vp?.width ?? 1280;
  const vh0 = vp?.height ?? 800;
  if (box.left >= vw0 || box.top >= vh0 || box.left + box.width <= 0 || box.top + box.height <= 0) {
    process.stdout.write(`[section-3-elementor-6:annotate:${stepKey}] box off-screen, failing loudly\n`);
    return { count: 0, labels: [] };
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
      } else {
        // No side has room: pin a down-pointer overlapping the top edge
        // instead of drawing nothing.
        const ax = Math.max(4, Math.min(cx - 14, vw - 32));
        const ay = Math.max(4, Math.min(Math.round(b.top) + 2, vh - 104));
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
  const keys = ["add-container", "open-widget-area", "pick-flexbox", "pick-structure", "open-widget-picker", "show-widgets"];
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
