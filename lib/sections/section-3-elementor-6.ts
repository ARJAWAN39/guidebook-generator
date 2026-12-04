import type { Frame, Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";
import { closeFloatingStructurePanel, dismissBlockingModals, ensureEditorBootedFast, resetEditorWorkspace, stabilizeCanvasAnimations } from "./editor-recovery";
import { aiClickTargetWithVision } from "../ai/vision-annotator";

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

export const buildEl6Steps = (
  startIndex: number,
  options?: { layoutEngine?: "containers" | "sections" | "unknown" },
): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const isClassicSections = options?.layoutEngine === "sections";
  const steps: PlanStep[] = [
    el6Step("add-container", i++, "Add a Container", "Click the + tab [Add Container] at the top of the canvas to start a new container.",
      "click", ["#elementor-preview-iframe"], ["Add Container"], "An empty box appears below it."),
    el6Step("open-widget-area", i++, "Open the Widget Area", "Click the + [Widget Area] inside the empty box to choose what fills it.",
      "click", ["#elementor-preview-iframe"], ["Widget Area"], isClassicSections ? "The structure options appear next." : "The layout question appears next."),
  ];
  if (!isClassicSections) {
    steps.push(
      el6Step("pick-flexbox", i++, "Pick Flexbox", "Click FLEXBOX [Flexbox Layout] when asked which layout to use.",
        "click", ["#elementor-preview-iframe"], ["Flexbox Layout"], "Flexbox stacks content freely."),
    );
  }
  steps.push(
    el6Step("pick-structure", i++, "Pick a Structure", "Click the tile you want [Structure Tile] under Select your structure; any layout works.",
      "click", ["#elementor-preview-iframe"], ["Structure Tile"], "Your chosen structure appears as empty columns."),
    el6Step("open-widget-picker", i++, "Open the Widget Picker", "Click the + [Widget Picker] in the new container bar to browse widgets.",
      "click", ["#elementor-preview-iframe"], ["Widget Picker"], "The Elements panel opens."),
    el6Step("show-widgets", i++, "Browse the Widgets", "Find the widget you want [Widget Tiles] in the Elements panel and drag it onto the canvas; Heading is only the example shown here. Nothing saves until Publish.",
      "click", ["#elementor-preview-iframe"], ["Widget Tiles"], "Reload throws the unsaved adds away."),
    el6Step("remove-section", i++, "Remove an Unwanted Section", "To delete a section you no longer need, hover near its top edge to reveal the pink handle bar, then click the × Delete icon [Delete Section] (or right-click the handle and choose Delete). Made a mistake? Press Ctrl + Z (or Cmd + Z) immediately to bring it back — nothing changes on the live site until you click Publish.",
      "click", ["#elementor-preview-iframe"], ["Delete Section"], "Ctrl + Z restores an accidentally deleted section."),
  );
  return { steps, nextIndex: i };
};

async function editorFrame(page: Page) {
  const el = await page.$("#elementor-preview-iframe");
  if (!el) return null;
  return el.contentFrame().catch(() => null);
}

export async function waitForEl6Stable(page: Page): Promise<void> {
  await ensureEditorBootedFast(page, 15000);
  await page.waitForTimeout(250);
}

/** One tab, human flow: each step replays the chain only as far as it needs
 *  (later steps reuse earlier state on the warm page). Every click is verified
 *  by the next stage appearing; a missing stage fails loudly downstream. */
const EL6_ORDER = ["add-container", "open-widget-area", "pick-flexbox", "pick-structure", "open-widget-picker", "show-widgets", "remove-section"];

/** Bring the canvas back to the page top, where the whole el6 chain lives
 *  (the add strip sits at the extreme bottom of this same document). */
async function el6CanvasTop(page: Page, frame: Frame): Promise<void> {
  await frame.evaluate(() => {
    window.scrollTo(0, 0);
  }).catch(() => undefined);
  await page.waitForTimeout(250).catch(() => undefined);
}

export interface El6Diagnostics {
  stepKey: string;
  addMode?: "top-handle" | "bottom-plus";
  targetRect?: { x: number; y: number; width: number; height: number } | null;
  aiTeacherUsed?: boolean;
  aiTeacherReason?: string;
  notes: string[];
}

const el6DiagByPage = new WeakMap<object, El6Diagnostics>();
const el6AddModeByPage = new WeakMap<object, "top-handle" | "bottom-plus">();

export function getLastEl6Diagnostics(page: Page): El6Diagnostics | undefined {
  return el6DiagByPage.get(page);
}

/** Page-coordinate viewport bounds (live window innerWidth/innerHeight, fallback viewportSize). */
async function el6LiveViewport(page: Page): Promise<{ width: number; height: number }> {
  const dims = await page
    .evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
    .catch(() => null);
  if (dims && dims.width > 100 && dims.height > 100) return dims;
  const vp = page.viewportSize();
  return { width: vp?.width ?? 1440, height: vp?.height ?? 1000 };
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
  // Pass 1: locate element and scroll with instant behavior (ERR-007: never read mid-smooth-scroll rect!)
  const matched = await frame.evaluate(
    (o: { s: string; t: string; fresh: boolean; scroll: boolean; tag: string }) => {
      const oldMarks = document.querySelectorAll("[data-el6-measuring='1']");
      for (let m = 0; m < oldMarks.length; m++) oldMarks[m].removeAttribute("data-el6-measuring");
      const els = document.querySelectorAll(o.s);
      for (let i = 0; i < els.length; i++) {
        const el = els[i] as HTMLElement;
        if (o.fresh && el.getAttribute("data-el6-seen") === "1") continue;
        if (o.t && (el.textContent || "").trim().toLowerCase().indexOf(o.t.toLowerCase()) === -1) continue;
        let hidden = false;
        let cur: HTMLElement | null = el;
        for (let k = 0; k < 6 && cur; k++) {
          const cs = window.getComputedStyle(cur);
          if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) {
            hidden = true;
            break;
          }
          cur = cur.parentElement;
        }
        if (hidden) continue;
        if (o.scroll) {
          el.scrollIntoView({ behavior: "instant", block: "center", inline: "nearest" });
        }
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        el.setAttribute("data-el6-measuring", "1");
        if (o.tag) el.setAttribute("data-el6-target", o.tag);
        return true;
      }
      return false;
    },
    { s: sel, t: opts?.text || "", fresh: !!opts?.freshOnly, scroll: !!opts?.scroll, tag: opts?.tag || "" },
  ).catch(() => false);
  if (!matched) return null;

  // Settle layout after instant scroll so iframe + element rects are 100% stationary
  if (opts?.scroll) {
    await page.waitForTimeout(120).catch(() => undefined);
  }

  const hit = await frame
    .evaluate(() => {
      const el = document.querySelector("[data-el6-measuring='1']") as HTMLElement | null;
      if (!el) return null;
      el.removeAttribute("data-el6-measuring");
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return null;
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    })
    .catch(() => null);
  if (!hit) return null;

  const off = await el6FrameOffset(page);
  if (!off) return null;
  const vp = await el6LiveViewport(page);
  const rawTop = hit.y + off.top;
  const rawBottom = rawTop + hit.height;
  if (rawBottom <= 12 || rawTop >= vp.height - 12) return null;
  const clampedTop = Math.max(8, rawTop);
  const clampedBot = Math.min(vp.height - 8, rawBottom);
  if (clampedBot <= clampedTop + 6) return null;
  return { x: hit.x + off.left, y: clampedTop, width: hit.width, height: clampedBot - clampedTop };
}

/** Click a matched DOM element inside the preview iframe directly (ERR-008: immune to coordinate/scroll drift!). */
async function el6ClickDomInFrame(
  page: Page,
  frame: Frame,
  sel: string,
  opts?: { text?: string; freshOnly?: boolean },
): Promise<boolean> {
  const clicked = await frame
    .evaluate(
      (o: { s: string; t: string; fresh: boolean }) => {
        const els = document.querySelectorAll(o.s);
        for (let i = 0; i < els.length; i++) {
          const el = els[i] as HTMLElement;
          if (o.fresh && el.getAttribute("data-el6-seen") === "1") continue;
          if (o.t && (el.textContent || "").trim().toLowerCase().indexOf(o.t.toLowerCase()) === -1) continue;
          let hidden = false;
          let cur: HTMLElement | null = el;
          for (let k = 0; k < 6 && cur; k++) {
            const cs = window.getComputedStyle(cur);
            if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) {
              hidden = true;
              break;
            }
            cur = cur.parentElement;
          }
          if (hidden) continue;
          el.scrollIntoView({ behavior: "instant", block: "center", inline: "nearest" });
          const r = el.getBoundingClientRect();
          if (r.width < 4 || r.height < 4) continue;
          if (typeof el.click === "function") el.click();
          else el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
          return true;
        }
        return false;
      },
      { s: sel, t: opts?.text || "", fresh: !!opts?.freshOnly },
    )
    .catch(() => false);
  if (clicked) {
    await page.waitForTimeout(650).catch(() => undefined);
  }
  return clicked;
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
  const vp = await el6LiveViewport(page);
  const boxes: { x: number; y: number; width: number; height: number }[] = [];
  for (let i = 0; i < hits.length; i++) {
    const box = { x: hits[i].x + off.left, y: hits[i].y + off.top, width: hits[i].width, height: hits[i].height };
    // Allow tall hero sections that start slightly above y=0 or extend below vp.height,
    // as long as a usable slice is visible inside the viewport.
    if (box.y + box.height < 40 || box.y > vp.height - 40) continue;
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
  'li.elementor-editor-element-setting.elementor-editor-element-add[title="Add Container"], li.elementor-editor-element-setting.elementor-editor-element-add[aria-label="Add Container"], li.elementor-editor-element-setting.elementor-editor-element-add[title="Add Section"], li.elementor-editor-element-setting.elementor-editor-element-add[aria-label="Add Section"], li.elementor-editor-element-add';
const EL6_QUICK_ADD =
  'button.elementor-add-section-area-button.elementor-add-section-button, .elementor-add-section-area-button.elementor-add-section-button';
const EL6_FLEX_BUTTON =
  ".flex-preset-button, .e-con-select-type__icons__icon, .e-con-select-type button, [class*='select-type'] button";
const EL6_FLEX_TEXT = "Flexbox";
const EL6_STRUCTURE_SEL =
  ".e-con-preset, li.elementor-preset, .elementor-preset, .elementor-select-preset-list li";
const EL6_STRUCTURE_TEXT = "Direction Column";
const EL6_FIRST_ADD =
  "div.elementor-first-add > div.elementor-icon.eicon-plus, .elementor-first-add .elementor-icon, .elementor-first-add i.eicon-plus, .elementor-first-add svg, .elementor-empty-view .elementor-first-add, .elementor-first-add, .e-con:not([data-el6-orig='1']) .elementor-empty-view";
const EL6_HEADING_TILE =
  "#elementor-panel button.elementor-element[data-library-element-type='heading'], #elementor-panel [draggable='true']:has-text('Heading'), #elementor-panel button:has-text('Heading'), #elementor-panel .elementor-element-wrapper .elementor-element:has(.title:text-is('Heading')), #elementor-panel .elementor-element-wrapper .elementor-element:has-text('Heading')";

const EL6_REMOVE_HANDLE =
  'li.elementor-editor-element-setting.elementor-editor-element-remove[title*="Delete" i], li.elementor-editor-element-setting.elementor-editor-element-remove[aria-label*="Delete" i], li.elementor-editor-element-remove, .elementor-editor-element-remove';

/** The element each step acts on: used to ensure the target exists and, as
 *  the annotate fallback, to box it when the prepare's stamp is gone. */
const EL6_TARGETS: Record<string, { sel: string; text?: string; freshOnly?: boolean }> = {
  "add-container": { sel: EL6_ADD_HANDLE },
  "open-widget-area": { sel: `${EL6_QUICK_ADD}, #elementor-add-new-section .elementor-add-section-button` },
  "pick-flexbox": { sel: EL6_FLEX_BUTTON, text: EL6_FLEX_TEXT },
  "pick-structure": { sel: EL6_STRUCTURE_SEL },
  "open-widget-picker": { sel: EL6_FIRST_ADD, freshOnly: true },
  "remove-section": { sel: EL6_REMOVE_HANDLE },
};

/** Detect Classic Elementor Sections mode (Flexbox Containers feature off):
 *  left panel offers "Inner Section" and no "Container" widget, or no .e-con on canvas. */
async function el6IsClassicSectionsSite(page: Page, frame: Frame): Promise<boolean> {
  const fromCanvas = await frame.evaluate(() => {
    const hasContainer = document.querySelectorAll(".e-con, [data-element_type='container']").length > 0;
    const hasSection = document.querySelectorAll(".elementor-section, [data-element_type='section']").length > 0;
    return !hasContainer && hasSection;
  }).catch(() => false);
  if (fromCanvas) return true;
  return page.evaluate(() => {
    const panel = document.querySelector("#elementor-panel");
    if (!panel) return false;
    const txt = (panel.textContent || "");
    return txt.indexOf("Inner Section") !== -1 && txt.indexOf("Flexbox") === -1 && !panel.querySelector("[data-library-element-type='container']");
  }).catch(() => false);
}

/** Bottom edge (page Y) of any sticky / Theme Builder header inside the preview iframe
 *  so mouse hovers and handle checks never land on top of the header template. */
async function el6HeaderBottom(page: Page, frame: Frame): Promise<number> {
  const off = await el6FrameOffset(page);
  if (!off) return 0;
  const localBottom = await frame.evaluate(() => {
    const headers = document.querySelectorAll("header, .elementor-location-header, [data-elementor-type='header'], .elementor-document-handle");
    let maxB = 0;
    for (let i = 0; i < headers.length; i++) {
      const h = headers[i] as HTMLElement;
      const r = h.getBoundingClientRect();
      if (r.width > 40 && r.height > 12 && r.top <= 40 && r.bottom > maxB && r.bottom < 320) {
        maxB = r.bottom;
      }
    }
    return maxB;
  }).catch(() => 0);
  return localBottom > 0 ? off.top + localBottom : off.top;
}

/** Hover candidate container/section hosts (skipping sticky header overlays) until the
 *  toolbar "+" (Add Container / Add Section) handle becomes strictly visible and uncovered. */
async function el6RevealAddHandle(
  page: Page,
  frame: Frame,
  tag = "",
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  const vp = await el6LiveViewport(page);
  const headerBottom = await el6HeaderBottom(page, frame);
  const minSafeY = Math.max(headerBottom + 18, 40);

  const tryVisibleHosts = async (): Promise<{ x: number; y: number; width: number; height: number } | null> => {
    const hosts = await el6VisibleBoxes(page, frame, ".elementor-element.e-con.e-empty", 3);
    const fallbacks = await el6VisibleBoxes(
      page,
      frame,
      ".elementor-element.e-con.e-parent, .elementor-element.e-con:not(.e-con-child), .elementor-top-section, [data-element_type='section']",
      6,
      "header,footer,.elementor-location-header,.elementor-location-footer,[data-elementor-type='header'],[data-elementor-type='footer']",
    );
    for (let i = 0; i < fallbacks.length; i++) {
      let dup = false;
      for (let k = 0; k < hosts.length; k++) {
        if (Math.abs(hosts[k].x - fallbacks[i].x) < 4 && Math.abs(hosts[k].y - fallbacks[i].y) < 4) { dup = true; break; }
      }
      if (!dup) hosts.push(fallbacks[i]);
    }
    for (let h = 0; h < hosts.length; h++) {
      const visibleTop = Math.max(hosts[h].y, minSafeY);
      const visibleBot = Math.min(hosts[h].y + hosts[h].height, vp.height - 40);
      if (visibleBot <= visibleTop + 20) continue;
      // Hover near the top-left padding of the section (away from centered text widgets) so section handles appear
      const hoverX = Math.round(hosts[h].x + Math.min(90, hosts[h].width * 0.2));
      const hoverY = Math.round(visibleTop + Math.min(28, (visibleBot - visibleTop) / 2));
      await page.mouse.move(hoverX, hoverY, { steps: 5 }).catch(() => undefined);
      await page.waitForTimeout(400).catch(() => undefined);
      for (let i = 0; i < 5; i++) {
        const box = await el6VisibleBox(page, frame, EL6_ADD_HANDLE, { tag });
        if (box && box.y >= headerBottom - 4) {
          // ERR-018: Verify the pink "+" handle is truly uncovered (NOT buried under Elementor's
          // teal "Header" .elementor-document-handle badge or sticky header overlay at y=0).
          const uncovered = await frame
            .evaluate((t: string) => {
              const btn = (t ? document.querySelector('[data-el6-target="' + t + '"]') : document.querySelector("li.elementor-editor-element-add")) as HTMLElement | null;
              if (!btn) return false;
              const r = btn.getBoundingClientRect();
              if (r.width < 6 || r.height < 6) return false;
              // Reject handles flush with the very top edge where Theme Builder "Header" pill overlaps
              if (r.top < 28) {
                if (t) btn.removeAttribute("data-el6-target");
                return false;
              }
              const docHandles = document.querySelectorAll(".elementor-document-handle");
              for (let d = 0; d < docHandles.length; d++) {
                const dh = docHandles[d] as HTMLElement;
                const dcs = window.getComputedStyle(dh);
                if (dcs.display === "none" || dcs.visibility === "hidden" || Number(dcs.opacity) === 0) continue;
                const dr = dh.getBoundingClientRect();
                if (dr.width < 10 || dr.height < 8) continue;
                const overlaps =
                  r.left - 8 < dr.right &&
                  r.right + 8 > dr.left &&
                  r.top - 8 < dr.bottom &&
                  r.bottom + 8 > dr.top;
                if (overlaps) {
                  if (t) btn.removeAttribute("data-el6-target");
                  return false;
                }
              }
              const cx = r.left + r.width / 2;
              const cy = r.top + r.height / 2;
              const topEl = document.elementFromPoint(cx, cy) as HTMLElement | null;
              if (topEl && topEl.closest(".elementor-document-handle, header, .elementor-location-header, [data-elementor-type='header']")) {
                if (t) btn.removeAttribute("data-el6-target");
                return false;
              }
              return true;
            }, tag)
            .catch(() => false);
          if (!uncovered) {
            await page.waitForTimeout(120).catch(() => undefined);
            continue;
          }
          el6AddModeByPage.set(page, "top-handle");
          // Pin the matched handle's owning section overlay visible so hover drift or OS cursor movement
          // can never hide/shift the pink [+ | ::: | ×] bar before annotate + screenshot!
          await frame
            .evaluate((t: string) => {
              const oldHosts = document.querySelectorAll("[data-el6-add-host='1']");
              for (let k = 0; k < oldHosts.length; k++) oldHosts[k].removeAttribute("data-el6-add-host");
              const btn = document.querySelector('[data-el6-target="' + t + '"]') as HTMLElement | null;
              const host = btn?.closest(".elementor-element") as HTMLElement | null;
              if (host) {
                host.setAttribute("data-el6-add-host", "1");
                if (!document.getElementById("el6-pin-add-overlay")) {
                  const st = document.createElement("style");
                  st.id = "el6-pin-add-overlay";
                  st.textContent =
                    "[data-el6-add-host='1'] > .elementor-element-overlay { display: block !important; opacity: 1 !important; visibility: visible !important; } " +
                    "[data-el6-add-host='1'] > .elementor-element-overlay .elementor-editor-element-settings { display: flex !important; opacity: 1 !important; visibility: visible !important; }";
                  (document.head || document.documentElement).appendChild(st);
                }
              }
            }, tag)
            .catch(() => undefined);
          return box;
        }
        await page.waitForTimeout(200).catch(() => undefined);
      }
    }
    return null;
  };

  const firstTry = await tryVisibleHosts();
  if (firstTry) return firstTry;

  // ERR-018: Scroll down step-by-step through top-level page sections (placing each section's
  // top edge cleanly at y = 240px, well below any transparent Header overlay) until a clean,
  // unobstructed pink [+ | ::: | ×] handle bar is found!
  for (let secIdx = 1; secIdx <= 4; secIdx++) {
    const scrolled = await frame
      .evaluate((idx: number) => {
        const secs = document.querySelectorAll(
          ".elementor-element.e-con.e-parent, .elementor-element.e-con:not(.e-con-child), .elementor-top-section, [data-element_type='section']",
        );
        const pageSecs: HTMLElement[] = [];
        for (let i = 0; i < secs.length; i++) {
          const el = secs[i] as HTMLElement;
          if (el.closest("header,footer,.elementor-location-header,.elementor-location-footer,[data-elementor-type='header'],[data-elementor-type='footer']")) continue;
          let nested = false;
          let up: HTMLElement | null = el.parentElement;
          while (up) {
            if (up.classList && (up.classList.contains("e-con") || up.classList.contains("elementor-section"))) {
              nested = true;
              break;
            }
            up = up.parentElement;
          }
          if (nested) continue;
          const r = el.getBoundingClientRect();
          if (r.width >= 300 && r.height >= 80) pageSecs.push(el);
        }
        const target = pageSecs[idx] || (idx === 1 ? pageSecs[0] : null);
        if (!target) return false;
        const tr = target.getBoundingClientRect();
        window.scrollTo({ top: Math.max(0, window.scrollY + tr.top - 240), behavior: "instant" as ScrollBehavior });
        return true;
      }, secIdx)
      .catch(() => false);
    if (!scrolled) break;
    await page.waitForTimeout(300).catch(() => undefined);
    const nextTry = await tryVisibleHosts();
    if (nextTry) return nextTry;
  }

  // Universal fallback: Elementor's permanent bottom "#elementor-add-new-section" "+" button (ERR-006 guard)
  const bottomAdd = await el6VisibleBox(
    page,
    frame,
    "#elementor-add-new-section .elementor-add-section-button, .elementor-add-section-area-button.elementor-add-section-button",
    { scroll: true, tag },
  );
  if (bottomAdd) {
    el6AddModeByPage.set(page, "bottom-plus");
    process.stdout.write("[section-3-elementor-6:reveal-handle] using bottom #elementor-add-new-section '+' fallback\n");
    return bottomAdd;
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
 *  page did not have before the click (verified, not guessed). Falls back to
 *  Elementor's permanent bottom #elementor-add-new-section "+" button if needed. */
async function el6EnsureFreshContainer(
  page: Page,
  frame: Frame,
  stepKey: string,
  tag = "",
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  const diag = el6DiagByPage.get(page);
  await el6MarkSeen(page, frame, EL6_QUICK_ADD);
  await el6MarkSeen(page, frame, EL6_FIRST_ADD);
  let quick = await el6VisibleBox(page, frame, EL6_QUICK_ADD, { scroll: true, tag });
  for (let attempt = 0; attempt < 2 && !quick; attempt++) {
    const handle = await el6RevealAddHandle(page, frame);
    if (!handle) break;
    // Only click if handle is a top section 'Add Container' handle; if it's already the bottom .elementor-add-section-button, that IS quick!
    if (el6AddModeByPage.get(page) === "bottom-plus") {
      quick = await el6VisibleBox(
        page,
        frame,
        "#elementor-add-new-section .elementor-add-section-button, .elementor-add-section-area-button.elementor-add-section-button",
        { scroll: true, tag },
      );
      break;
    }
    await el6ClickDomInFrame(page, frame, EL6_ADD_HANDLE);
    for (let i = 0; i < 6 && !quick; i++) {
      quick = await el6VisibleBox(page, frame, EL6_QUICK_ADD, { freshOnly: true, scroll: true, tag });
      if (!quick) await page.waitForTimeout(300).catch(() => undefined);
    }
  }
  if (!quick) {
    quick = await el6VisibleBox(
      page,
      frame,
      "#elementor-add-new-section .elementor-add-section-button, .elementor-add-section-area-button.elementor-add-section-button",
      { scroll: true, tag },
    );
    if (quick) {
      process.stdout.write(`[section-3-elementor-6:prepare:${stepKey}] using permanent bottom #elementor-add-new-section "+" area\n`);
    }
  }
  if (!quick) {
    const aiClick = await aiClickTargetWithVision(
      page,
      `el6-ai-fresh-${stepKey}`,
      "Click Add Section or Add Container '+' Button",
      "Click the pink '+' Add Container / Add Section button on the Elementor canvas to open the new section area.",
      "Add Container",
    );
    if (aiClick.clicked) {
      if (diag) {
        diag.aiTeacherUsed = true;
        diag.aiTeacherReason = aiClick.reason;
      }
      quick = await el6VisibleBox(
        page,
        frame,
        `${EL6_QUICK_ADD}, #elementor-add-new-section .elementor-add-section-button`,
        { scroll: true, tag },
      );
    }
  }
  if (!quick) {
    diag?.notes.push("No quick-add '+' button found in el6EnsureFreshContainer");
    process.stdout.write(`[section-3-elementor-6:prepare:${stepKey}] no fresh container appeared after clicking the Add Container handle\n`);
  }
  return quick;
}

/** Ensure the layout question (Flexbox/Grid) is open using direct DOM clicks + AI Teacher verification (ERR-008). */
async function el6EnsureLayoutDialog(
  page: Page,
  frame: Frame,
  stepKey: string,
  tag = "",
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  const diag = el6DiagByPage.get(page);
  let flex =
    (await el6VisibleBox(page, frame, EL6_FLEX_BUTTON, { text: EL6_FLEX_TEXT, scroll: true, tag })) ||
    (await el6VisibleBox(page, frame, EL6_FLEX_BUTTON, { scroll: true, tag }));
  if (flex) return flex;

  const quick = await el6EnsureFreshContainer(page, frame, stepKey);
  if (!quick) return null;

  // Click the actual DOM '+' button directly (never raw coordinates that miss after smooth scroll!)
  await el6ClickDomInFrame(
    page,
    frame,
    `${EL6_QUICK_ADD}, #elementor-add-new-section .elementor-add-section-button`,
  );

  for (let i = 0; i < 8 && !flex; i++) {
    flex =
      (await el6VisibleBox(page, frame, EL6_FLEX_BUTTON, { text: EL6_FLEX_TEXT, scroll: true, tag })) ||
      (await el6VisibleBox(page, frame, EL6_FLEX_BUTTON, { scroll: true, tag }));
    if (flex) return flex;
    // If Classic Sections presets opened directly without a Flexbox/Grid question, exit early cleanly
    const presetDirect = await el6VisibleBox(page, frame, EL6_STRUCTURE_SEL, { scroll: true });
    if (presetDirect) {
      diag?.notes.push("Classic structure presets opened directly without Flexbox chooser");
      return null;
    }
    await page.waitForTimeout(300).catch(() => undefined);
  }

  // Closed-Loop AI Teacher Recovery if clicking '+' was intercepted or custom Elementor UI differed
  const aiTeach = await aiClickTargetWithVision(
    page,
    `el6-teach-layout-${stepKey}`,
    "Open Flexbox / Grid Layout Chooser",
    "Click the pink round '+' button inside the dashed 'Drag widget here' box on the Elementor canvas so the Flexbox / Grid layout options appear.",
    "Add New Container + Button",
  );
  if (aiTeach.clicked) {
    if (diag) {
      diag.aiTeacherUsed = true;
      diag.aiTeacherReason = aiTeach.reason;
    }
    for (let i = 0; i < 6 && !flex; i++) {
      flex =
        (await el6VisibleBox(page, frame, EL6_FLEX_BUTTON, { text: EL6_FLEX_TEXT, scroll: true, tag })) ||
        (await el6VisibleBox(page, frame, EL6_FLEX_BUTTON, { scroll: true, tag }));
      if (!flex) await page.waitForTimeout(300).catch(() => undefined);
    }
  }

  if (!flex) {
    diag?.notes.push("Layout chooser (Flexbox/Grid) did not appear after DOM click + AI Teacher");
    process.stdout.write(`[section-3-elementor-6:prepare:${stepKey}] layout question did not open\n`);
  }
  return flex;
}

/** Ensure the structure tiles are open; return the first preset tile. */
async function el6EnsureStructureTiles(
  page: Page,
  frame: Frame,
  stepKey: string,
  tag = "",
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  const diag = el6DiagByPage.get(page);
  let tile =
    (await el6VisibleBox(page, frame, ".e-con-preset", { text: EL6_STRUCTURE_TEXT, scroll: true, tag })) ||
    (await el6VisibleBox(page, frame, EL6_STRUCTURE_SEL, { scroll: true, tag }));
  if (tile) return tile;

  const flex = await el6EnsureLayoutDialog(page, frame, stepKey);
  if (flex) {
    const clickedFlex =
      (await el6ClickDomInFrame(page, frame, EL6_FLEX_BUTTON, { text: EL6_FLEX_TEXT })) ||
      (await el6ClickDomInFrame(page, frame, EL6_FLEX_BUTTON));
    if (!clickedFlex) await el6ClickAt(page, flex);
  }

  for (let i = 0; i < 8 && !tile; i++) {
    tile =
      (await el6VisibleBox(page, frame, ".e-con-preset", { text: EL6_STRUCTURE_TEXT, scroll: true, tag })) ||
      (await el6VisibleBox(page, frame, EL6_STRUCTURE_SEL, { scroll: true, tag }));
    if (!tile) await page.waitForTimeout(300).catch(() => undefined);
  }

  if (!tile) {
    const aiTeach = await aiClickTargetWithVision(
      page,
      `el6-teach-struct-${stepKey}`,
      "Select Flexbox to Open Structure Presets",
      "Click the 'Flexbox' option inside the Elementor canvas box so 'Select your structure' preset tiles appear.",
      "Flexbox Option",
    );
    if (aiTeach.clicked) {
      if (diag) {
        diag.aiTeacherUsed = true;
        diag.aiTeacherReason = aiTeach.reason;
      }
      for (let i = 0; i < 6 && !tile; i++) {
        tile =
          (await el6VisibleBox(page, frame, ".e-con-preset", { text: EL6_STRUCTURE_TEXT, scroll: true, tag })) ||
          (await el6VisibleBox(page, frame, EL6_STRUCTURE_SEL, { scroll: true, tag }));
        if (!tile) await page.waitForTimeout(300).catch(() => undefined);
      }
    }
  }

  if (!tile) {
    diag?.notes.push("Structure tiles did not appear after Flexbox selection");
    process.stdout.write(`[section-3-elementor-6:prepare:${stepKey}] structure tiles did not open\n`);
  }
  return tile;
}

/** Ensure a NEW column/container exists by clicking a structure preset tile; return its '+' picker. */
async function el6EnsureFreshStructure(
  page: Page,
  frame: Frame,
  stepKey: string,
  tag = "",
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  const diag = el6DiagByPage.get(page);
  let add = await el6VisibleBox(page, frame, EL6_FIRST_ADD, { freshOnly: true, scroll: true, tag });
  if (add) return add;

  const tile = await el6EnsureStructureTiles(page, frame, stepKey);
  if (!tile) return null;

  await el6MarkSeen(page, frame, EL6_FIRST_ADD);
  const clickedTile =
    (await el6ClickDomInFrame(page, frame, ".e-con-preset", { text: EL6_STRUCTURE_TEXT })) ||
    (await el6ClickDomInFrame(page, frame, EL6_STRUCTURE_SEL));
  if (!clickedTile) await el6ClickAt(page, tile);

  await closeFloatingStructurePanel(page, `el6:after-structure:${stepKey}`);
  await dismissBlockingModals(page, `el6:after-structure:${stepKey}`);

  for (let i = 0; i < 8 && !add; i++) {
    add = await el6VisibleBox(page, frame, EL6_FIRST_ADD, { freshOnly: true, scroll: true, tag });
    if (!add) await page.waitForTimeout(300).catch(() => undefined);
  }
  if (!add) {
    // Also check any newly inserted empty container without freshOnly filter in case Elementor reused wrapper nodes
    add = await el6VisibleBox(
      page,
      frame,
      ".e-con:not([data-el6-orig='1']) .elementor-first-add, .elementor-top-section:not([data-el6-orig='1']) .elementor-first-add, .e-con.e-empty:not([data-el6-orig='1'])",
      { scroll: true, tag },
    );
  }
  if (!add) {
    diag?.notes.push("New container '+' widget picker did not appear after clicking structure preset");
    process.stdout.write(`[section-3-elementor-6:prepare:${stepKey}] the new column "+" never appeared\n`);
  }
  return add;
}

/** Each figure shows the element the reader must click, highlighted in its
 *  natural state. Every step verifies its own target exists (building the
 *  earlier chain state only when it is missing) and then hovers/clicks
 *  exactly that element - no guessing how far the flow already is (field
 *  check 2026-10-17: a page with its own hidden marker buttons fooled the
 *  old stage reader, so steps 2-4 captured no target). */
export async function prepareEl6Step(page: Page, stepKey: string): Promise<void> {
  const diag: El6Diagnostics = { stepKey, notes: [] };
  el6DiagByPage.set(page, diag);
  await waitForEl6Stable(page);
  await closeFloatingStructurePanel(page, `el6:${stepKey}`);
  await dismissBlockingModals(page, `el6:${stepKey}`);
  await stabilizeCanvasAnimations(page);
  try {
    const frame = await editorFrame(page);
    if (!frame) return;
    if (stepKey === "add-container") {
      // Tag existing empty containers/sections before Chapter 11 creates its demo container
      // so restoreEl6Step can delete ONLY our newly added demo container in-place without reloading.
      await frame.evaluate(() => {
        const existing = document.querySelectorAll(".elementor-element.e-con, .elementor-top-section, [data-element_type='section'], [data-element_type='container']");
        for (let i = 0; i < existing.length; i++) {
          (existing[i] as HTMLElement).setAttribute("data-el6-orig", "1");
        }
      }).catch(() => undefined);
    }
    if (await page.locator("#elementor-panel-page-menu").isVisible({ timeout: 400 }).catch(() => false)) {
      await page.locator("#elementor-panel-header-add-button").click({ timeout: 1500 }).catch(() => undefined);
      await page.waitForTimeout(250);
    }
    const idx = EL6_ORDER.indexOf(stepKey);
    if (idx === -1) return;
    if (stepKey !== "show-widgets" && stepKey !== "remove-section") await el6CanvasTop(page, frame);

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
        if (await el6IsClassicSectionsSite(page, frame)) {
          process.stdout.write("[section-3-elementor-6:prepare:pick-flexbox] classic sections site detected; skipping Flexbox step\n");
          break;
        }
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
        const add = await el6EnsureFreshStructure(page, frame, stepKey, stepKey);
        if (add) {
          const clickedAdd = await el6ClickDomInFrame(page, frame, EL6_FIRST_ADD, { freshOnly: true });
          if (!clickedAdd) await el6ClickAt(page, add);
        }
        await dismissBlockingModals(page, `el6:show-widgets`);
        let tile = page.locator(EL6_HEADING_TILE).first();
        if (!(await tile.isVisible().catch(() => false))) {
          const addPanelBtn = page.locator("#elementor-panel-header-add-button, header button[aria-label='Add Element']").first();
          if (await addPanelBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
            await addPanelBtn.click({ timeout: 2000 }).catch(() => undefined);
            await page.waitForTimeout(300).catch(() => undefined);
            await dismissBlockingModals(page, `el6:show-widgets:after-panel`);
          }
          tile = page.locator(EL6_HEADING_TILE).first();
        }
        if (await tile.isVisible().catch(() => false)) {
          await tile.hover({ timeout: 4000 }).catch(() => undefined);
          await page.waitForTimeout(300).catch(() => undefined);
        }
        break;
      }
      case "remove-section": {
        // Close any leftover inline add-section drawer first so it doesn't intercept hovers
        await frame
          .evaluate(() => {
            const closeBtns = document.querySelectorAll(".elementor-add-section-close");
            for (let i = 0; i < closeBtns.length; i++) {
              const b = closeBtns[i] as HTMLElement;
              const r = b.getBoundingClientRect();
              if (r.width > 0 && r.height > 0) b.click();
            }
          })
          .catch(() => undefined);

        // Scroll a top-level section/container (preferring our newly added demo container) cleanly into view
        await frame
          .evaluate(() => {
            const freshTop = document.querySelectorAll(
              ".e-con.e-parent:not([data-el6-orig='1']), .e-con:not(.e-con-child):not([data-el6-orig='1']), .elementor-top-section:not([data-el6-orig='1'])",
            );
            const fallbackTop = document.querySelectorAll(
              ".e-con.e-parent, .elementor-element.e-con:not(.e-con-child), .elementor-top-section, [data-element_type='section']",
            );
            const pool = freshTop.length > 0 ? freshTop : fallbackTop;
            let chosen: HTMLElement | null = null;
            for (let i = 0; i < pool.length; i++) {
              const el = pool[i] as HTMLElement;
              if (
                el.closest(
                  "header,footer,.elementor-location-header,.elementor-location-footer,[data-elementor-type='header'],[data-elementor-type='footer']",
                )
              ) {
                continue;
              }
              const r = el.getBoundingClientRect();
              if (r.width >= 200 && r.height >= 36) {
                chosen = el;
                // If using fallback page sections, prefer the 2nd section so sticky headers never cover its top handle
                if (freshTop.length > 0 || i >= 1) break;
              }
            }
            if (chosen) {
              const old = document.querySelectorAll("[data-el6-rm-host='1']");
              for (let k = 0; k < old.length; k++) old[k].removeAttribute("data-el6-rm-host");
              chosen.setAttribute("data-el6-rm-host", "1");
              const tr = chosen.getBoundingClientRect();
              window.scrollTo({ top: Math.max(0, window.scrollY + tr.top - 260), behavior: "instant" as ScrollBehavior });
            }
          })
          .catch(() => undefined);
        await page.waitForTimeout(180).catch(() => undefined);
        await page.bringToFront().catch(() => undefined);

        const hostBox = await frame
          .evaluate(() => {
            const el = document.querySelector("[data-el6-rm-host='1']") as HTMLElement | null;
            if (!el) return null;
            // Pin this section's Elementor overlay handle bar visible so neither scroll nor OS focus loss hides the pink [+|:::|×] bar before screenshot capture
            if (!document.getElementById("el6-pin-rm-overlay")) {
              const st = document.createElement("style");
              st.id = "el6-pin-rm-overlay";
              st.textContent =
                "[data-el6-rm-host='1'] > .elementor-element-overlay { display: block !important; opacity: 1 !important; visibility: visible !important; } " +
                "[data-el6-rm-host='1'] > .elementor-element-overlay .elementor-editor-element-settings { display: flex !important; opacity: 1 !important; visibility: visible !important; }";
              (document.head || document.documentElement).appendChild(st);
            }
            const r = el.getBoundingClientRect();
            el.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true, cancelable: true }));
            el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, cancelable: true }));
            return r.width >= 100 && r.height >= 30 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
          })
          .catch(() => null);

        const off = await el6FrameOffset(page);
        if (hostBox && off) {
          const vp = await el6LiveViewport(page);
          const headerBottom = await el6HeaderBottom(page, frame);
          const topEdgeY = Math.max(headerBottom + 14, Math.min(vp.height - 60, hostBox.y + off.top + 8));
          const centerX = Math.round(hostBox.x + off.left + hostBox.width * 0.5);
          const leftPadX = Math.round(hostBox.x + off.left + Math.min(80, hostBox.width * 0.18));

          // Probe hover points along top edge + click border to activate .elementor-element-editable (persists handle in headed mode)
          await page.mouse.move(centerX, topEdgeY, { steps: 5 }).catch(() => undefined);
          await page.waitForTimeout(300).catch(() => undefined);
          let delBox = await el6VisibleBox(page, frame, EL6_REMOVE_HANDLE, { tag: stepKey });

          if (!delBox) {
            await page.mouse.move(leftPadX, topEdgeY + 8, { steps: 4 }).catch(() => undefined);
            await page.waitForTimeout(250).catch(() => undefined);
            // Click edit handle or top-left container padding so Elementor selects the container & keeps overlay visible
            await frame
              .evaluate(() => {
                const host = document.querySelector("[data-el6-rm-host='1']") as HTMLElement | null;
                if (!host) return;
                const editBtn = host.querySelector(
                  ":scope > .elementor-element-overlay .elementor-editor-element-edit, .elementor-editor-element-edit",
                ) as HTMLElement | null;
                if (editBtn) editBtn.click();
                else host.click();
              })
              .catch(() => undefined);
            await page.waitForTimeout(300).catch(() => undefined);
            await page.mouse.move(centerX, Math.max(44, hostBox.y + off.top - 8), { steps: 4 }).catch(() => undefined);
            await page.waitForTimeout(250).catch(() => undefined);
            delBox = await el6VisibleBox(page, frame, EL6_REMOVE_HANDLE, { tag: stepKey });
          }

          // Deterministic fallback: open Elementor's native right-click context menu ("or right-click the handle and choose Delete")
          if (!delBox) {
            diag?.notes.push("Hover '×' handle hidden; opening right-click Delete context menu");
            await page.mouse.click(leftPadX, topEdgeY + 12, { button: "right" }).catch(() => undefined);
            await page.waitForTimeout(400).catch(() => undefined);
          } else {
            await el6HoverAt(page, delBox);
          }
        } else {
          diag?.notes.push("No suitable top-level section/container found on canvas for remove-section");
        }
        break;
      }
    }
    await page.waitForTimeout(500).catch(() => undefined);
  } catch {
    // Non-fatal.
  }
}

/** Remove the temporary demo container in-place (<250ms, ZERO reload) so later Elementor chapters keep the warm session. */
export async function restoreEl6Step(page: Page, stepKey: string): Promise<void> {
  try {
    await page.keyboard.press("Escape").catch(() => undefined);
    if (stepKey === "add-container") {
      const frame = await editorFrame(page);
      if (frame) {
        await frame
          .evaluate(() => {
            const st = document.getElementById("el6-pin-add-overlay");
            if (st) st.remove();
            const hosts = document.querySelectorAll("[data-el6-add-host='1']");
            for (let i = 0; i < hosts.length; i++) hosts[i].removeAttribute("data-el6-add-host");
          })
          .catch(() => undefined);
      }
    }
    if (stepKey === "remove-section") {
      const frame = await editorFrame(page);
      if (frame) {
        await frame.evaluate(() => {
          const pinStyle = document.getElementById("el6-pin-rm-overlay");
          if (pinStyle) pinStyle.remove();
          const rmHosts = document.querySelectorAll("[data-el6-rm-host='1']");
          for (let i = 0; i < rmHosts.length; i++) rmHosts[i].removeAttribute("data-el6-rm-host");
          // Close any inline add-section area close "X" first
          const closeAddBtns = document.querySelectorAll(".elementor-add-section-close");
          for (let i = 0; i < closeAddBtns.length; i++) {
            const b = closeAddBtns[i] as HTMLElement;
            const r = b.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) b.click();
          }
          // Remove any top-level empty container/section created during Chapter 11 (lacking data-el6-orig="1")
          const secs = document.querySelectorAll(".e-con:not([data-el6-orig='1']), .elementor-top-section:not([data-el6-orig='1'])");
          for (let i = 0; i < secs.length; i++) {
            const s = secs[i] as HTMLElement;
            const delBtn = s.querySelector(
              ":scope > .elementor-element-overlay .elementor-editor-element-remove, .elementor-editor-element-remove",
            ) as HTMLElement | null;
            if (delBtn) delBtn.click();
          }
        }).catch(() => undefined);
        await page.waitForTimeout(200).catch(() => undefined);
      }
      await resetEditorWorkspace(page, { tag: "el6:restore:final" });
    }
  } catch {
    // Non-fatal.
  }
}

export interface El6AnnotationResult {
  count: number;
  labels: string[];
  updatedInstruction?: string;
}

export async function annotateEl6Step(page: Page, stepKey: string): Promise<El6AnnotationResult> {
  const diag = el6DiagByPage.get(page);
  const labels: Record<string, string> = {
    "add-container": "Add Container",
    "open-widget-area": "Widget Area",
    "pick-flexbox": "Flexbox Layout",
    "pick-structure": "Structure Tile",
    "open-widget-picker": "Widget Picker",
    "show-widgets": "Widget Tiles",
    "remove-section": "Delete Section",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-3-elementor-6: unknown step "${stepKey}"`);
  await dismissBlockingModals(page, `el6:annotate:${stepKey}`);
  const frame = await editorFrame(page);
  let box: { left: number; top: number; width: number; height: number } | null = null;
  let updatedInstruction: string | undefined;

  if (stepKey === "show-widgets") {
    const tile = page.locator(EL6_HEADING_TILE).first();
    if (await tile.isVisible().catch(() => false)) {
      const b = await tile.boundingBox();
      if (b) box = { left: b.x, top: b.y, width: b.width, height: b.height };
    }
  } else if (frame) {
    if (stepKey === "pick-flexbox") {
      const hasFlex =
        (await el6VisibleBox(page, frame, EL6_FLEX_BUTTON, { text: EL6_FLEX_TEXT })) ||
        (await el6VisibleBox(page, frame, EL6_FLEX_BUTTON));
      if (!hasFlex) {
        const isClassic =
          (await el6IsClassicSectionsSite(page, frame)) ||
          Boolean(await el6VisibleBox(page, frame, "li.elementor-preset, .elementor-preset"));
        if (isClassic) {
          process.stdout.write("[section-3-elementor-6:annotate:pick-flexbox] classic sections site (no Flexbox dialog); skipping step cleanly\n");
          return { count: 0, labels: ["__SKIP_CLASSIC_NO_FLEXBOX__"] };
        }
      }
    }
    const target = EL6_TARGETS[stepKey];
    if (target) {
      // ERR-006 guard: pass scroll:true for bottom-plus / structure steps,
      // but NEVER scroll hover-pinned handles ("remove-section" / top "add-container") or the overlay shifts off-cursor!
      const shouldScroll =
        stepKey !== "remove-section" &&
        (stepKey !== "add-container" || el6AddModeByPage.get(page) === "bottom-plus");
      let b = await el6VisibleBox(page, frame, `[data-el6-target="${stepKey}"]`, { scroll: shouldScroll });
      if (!b && stepKey === "remove-section") {
        b = await el6VisibleBox(
          page,
          frame,
          `[data-el6-rm-host="1"] > .elementor-element-overlay .elementor-editor-element-remove, [data-el6-rm-host="1"] .elementor-editor-element-remove`,
          { scroll: false },
        );
      }
      if (!b) b = await el6VisibleBox(page, frame, target.sel, { text: target.text, freshOnly: target.freshOnly, scroll: shouldScroll });
      if (!b && stepKey === "add-container") {
        b = await el6VisibleBox(
          page,
          frame,
          "#elementor-add-new-section .elementor-add-section-button, .elementor-add-section-area-button.elementor-add-section-button",
          { scroll: true },
        );
        if (b) el6AddModeByPage.set(page, "bottom-plus");
      }
      if (!b && stepKey === "remove-section") {
        // Check context-menu Delete item inside iframe first, then parent editor document; if not open yet, open via right-click right now!
        const readDeleteMenu = async () => {
          let m = await el6VisibleBox(
            page,
            frame,
            ".elementor-context-menu-list__item-delete, .elementor-context-menu .elementor-context-menu-list__item",
            { text: "Delete" },
          );
          if (!m) {
            const menuLoc = page
              .locator(
                ".elementor-context-menu .elementor-context-menu-list__item-delete, .elementor-context-menu .elementor-context-menu-list__item:has-text('Delete')",
              )
              .first();
            if (await menuLoc.isVisible().catch(() => false)) {
              const mb = await menuLoc.boundingBox().catch(() => null);
              if (mb && mb.width > 8 && mb.height > 8) {
                m = { x: mb.x, y: mb.y, width: mb.width, height: mb.height };
              }
            }
          }
          return m;
        };
        b = await readDeleteMenu();
        if (!b) {
          const hostRect = await el6VisibleBox(page, frame, "[data-el6-rm-host='1'], .e-con.e-parent, .elementor-top-section", { scroll: false });
          if (hostRect) {
            await page.mouse.click(Math.round(hostRect.x + Math.min(80, hostRect.width * 0.2)), Math.round(hostRect.y + Math.min(28, hostRect.height / 2)), { button: "right" }).catch(() => undefined);
            await page.waitForTimeout(450).catch(() => undefined);
            b = await readDeleteMenu();
          }
        }
        if (b) {
          updatedInstruction =
            "Right-click the section or container you no longer need and click Delete [Delete Section] in the menu (or click the × icon on its pink top handle bar). Made a mistake? Press Ctrl + Z (or Cmd + Z) immediately to bring it back — nothing changes on the live site until you click Publish.";
        }
      }
      if (b) {
        box = { left: b.x, top: b.y, width: b.width, height: b.height };
        if (diag) diag.targetRect = b;
      }
    }
  }
  if (stepKey === "add-container" && el6AddModeByPage.get(page) === "bottom-plus") {
    updatedInstruction =
      "Scroll to the dashed add-section area on the canvas and click the pink + button [Add Container] to start a new container.";
  }
  if (!box) {
    diag?.notes.push(`annotateEl6Step("${stepKey}") resolved null box`);
    return { count: 0, labels: [] };
  }
  const liveVp = await el6LiveViewport(page);
  if (box.left >= liveVp.width || box.top >= liveVp.height || box.left + box.width <= 0 || box.top + box.height <= 0) {
    diag?.notes.push(`box off-screen (${JSON.stringify(box)} vs ${liveVp.width}x${liveVp.height})`);
    process.stdout.write(`[section-3-elementor-6:annotate:${stepKey}] box off-screen, failing loudly\n`);
    return { count: 0, labels: [] };
  }
  const preferLeftOrTopArrow = stepKey === "open-widget-area" || stepKey === "add-container" || stepKey === "remove-section";
  const full = { left: box.left, top: box.top, width: box.width, height: box.height, right: box.left + box.width, bottom: box.top + box.height };
  await page.evaluate(({ b, avoidRight }) => {
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const panelEl = document.querySelector("#elementor-panel") as HTMLElement | null;
    const panelRight = panelEl ? Math.round(panelEl.getBoundingClientRect().right) : 0;
    const boxEl = document.createElement("div");
    boxEl.className = "guidebook-annotation-box";
    boxEl.setAttribute("style", "position:fixed;top:" + Math.round(b.top - 2) + "px;left:" + Math.round(b.left - 2) + "px;width:" + Math.round(b.width + 4) + "px;height:" + Math.round(b.height + 4) + "px;border:2.5px solid #e11d48;border-radius:6px;background-color:rgba(225, 29, 72, 0.08);box-shadow:0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25);pointer-events:none;z-index:999999;");
    document.body.appendChild(boxEl);
    // Exterior-only pointer arrow, avoiding sibling circle buttons on the right (ERR-001 & ERR-007)
    {
      const ac = "#e11d48";
      const cy = Math.round((b.top + b.bottom) / 2);
      const cx = Math.round((b.left + b.right) / 2);
      const open = '<svg xmlns="http://www.w3.org/2000/svg" class="guidebook-annotation-badge" style="position:fixed;overflow:visible;pointer-events:none;z-index:1000000;';
      const close = "</svg>";
      let arrow = "";
      if (avoidRight && b.left - 104 >= Math.max(4, panelRight + 8)) {
        const ax = Math.round(b.left - 102);
        const ay = Math.max(36, Math.min(cy - 14, vh - 32));
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:100px;height:28px;">'
          + '<line x1="2" y1="14" x2="78" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="2" y1="14" x2="78" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M96,14 L78,5 L78,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
      } else if (!avoidRight && b.right + 104 <= vw - 4) {
        const ax = Math.round(b.right + 2);
        const ay = Math.max(36, Math.min(cy - 14, vh - 32));
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:100px;height:28px;">'
          + '<line x1="98" y1="14" x2="22" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="98" y1="14" x2="22" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M4,14 L22,5 L22,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
      } else if (b.left - 104 >= Math.max(4, panelRight + 8)) {
        const ax = Math.round(b.left - 102);
        const ay = Math.max(36, Math.min(cy - 14, vh - 32));
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:100px;height:28px;">'
          + '<line x1="2" y1="14" x2="78" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="2" y1="14" x2="78" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M96,14 L78,5 L78,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
      } else if (b.top - 76 >= 4) {
        const ax = Math.max(8, Math.min(cx - 14, vw - 36));
        const ay = Math.round(b.top - 74);
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:28px;height:72px;">'
          + '<line x1="14" y1="4" x2="14" y2="54" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="14" y1="4" x2="14" y2="54" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M14,70 L5,52 L23,52 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
      } else if (b.bottom + 76 <= vh - 4) {
        const ax = Math.max(8, Math.min(cx - 14, vw - 36));
        const ay = Math.round(b.bottom + 2);
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:28px;height:72px;">'
          + '<line x1="14" y1="68" x2="14" y2="18" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="14" y1="68" x2="14" y2="18" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M14,2 L5,20 L23,20 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
      }
      if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
    }
  }, { b: full, avoidRight: preferLeftOrTopArrow });
  return { count: 1, labels: [label], updatedInstruction };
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
  const keys = ["add-container", "open-widget-area", "pick-flexbox", "pick-structure", "open-widget-picker", "show-widgets", "remove-section"];
  const hasStructureShot = Boolean(byId.get("el6-pick-structure")?.screenshotUrl);
  let num = 0;
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el6-${keys[i]}`);
    // Omit Pick Flexbox on Classic Section sites where Elementor skips straight to Select Your Structure
    // (either omitted at plan time so step is undefined, or flagged notApplicable at runtime).
    if (
      keys[i] === "pick-flexbox" &&
      (step?.notApplicable ||
        step?.step.labels?.includes("__SKIP_CLASSIC_NO_FLEXBOX__") ||
        ((!step || !step.screenshotUrl) && hasStructureShot))
    ) {
      continue;
    }
    // Backwards-compatible fallback when regenerating an older cached scan whose plan predated 11.7 (`el6-remove-section`)
    if (keys[i] === "remove-section" && !step) {
      num++;
      md += `### 11.${num} Remove an Unwanted Section\n`;
      md += `To delete a section you no longer need, hover near its top edge to reveal the pink handle bar, then click the **×** Delete icon (or right-click the handle and choose **Delete**). Made a mistake? Press \`Ctrl + Z\` (or \`Cmd + Z\`) immediately to bring it back — nothing changes on the live site until you click **Publish**.\n\n`;
      continue;
    }
    num++;
    const label = step?.step.labels?.join(" + ") || keys[i];
    md += `### 11.${num} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, `11.${num}`) || missingNote;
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
  buildSteps(ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildEl6Steps(startIndex, { layoutEngine: ctx.elementorProfile?.layoutEngine });
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isEl6Step(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isEl6Step(s.step));
  },
};
