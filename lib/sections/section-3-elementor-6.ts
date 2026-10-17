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

/** Click the first visible leaf matching exact text or aria/title words. Flat
 *  evaluate (no nested helpers: they get __name-wrapped and throw). */
async function clickLeafText(
  scope: Page | Frame,
  opts: { texts: string[]; ariaWords?: string[]; lastContainer?: boolean },
): Promise<string> {
  const hit = await scope.evaluate((o: { texts: string[]; ariaWords: string[]; lastContainer: boolean }) => {
    const roots: ParentNode[] = [document];
    if (o.lastContainer) {
      const cons = document.querySelectorAll("section,[data-element_type='container'],.e-con");
      if (cons.length > 0) roots.unshift(cons[cons.length - 1]);
    }
    let fallback = "";
    for (let ri = 0; ri < roots.length; ri++) {
      const els = roots[ri].querySelectorAll("button,a,div,span,li,i");
      for (let i = 0; i < els.length; i++) {
        const h = els[i] as HTMLElement;
        const style = window.getComputedStyle(h);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const r = h.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        const t = (h.innerText || "").trim();
        const a = (((h.getAttribute("aria-label") || "") + " " + (h.getAttribute("title") || "")).trim()).toLowerCase();
        let exact = false;
        for (let w = 0; w < o.texts.length; w++) {
          if (t === o.texts[w]) { exact = true; break; }
        }
        if (exact) {
          (h as HTMLElement).click();
          return `exact:${t.slice(0, 30)}`;
        }
        if (!fallback) {
          for (let w = 0; w < o.ariaWords.length; w++) {
            if (a.indexOf(o.ariaWords[w]) !== -1) { fallback = `aria:${t.slice(0, 30)}`; break; }
          }
        }
      }
      if (fallback && o.lastContainer && ri === 0) break;
    }
    if (fallback) {
      for (let ri = 0; ri < roots.length; ri++) {
        const els = roots[ri].querySelectorAll("button,a,div,span,li,i");
        for (let i = 0; i < els.length; i++) {
          const h = els[i] as HTMLElement;
          const a = (((h.getAttribute("aria-label") || "") + " " + (h.getAttribute("title") || "")).trim()).toLowerCase();
          for (let w = 0; w < o.ariaWords.length; w++) {
            if (a.indexOf(o.ariaWords[w]) !== -1) {
              const r = h.getBoundingClientRect();
              if (r.width < 4 || r.height < 4) continue;
              (h as HTMLElement).click();
              return fallback;
            }
          }
        }
        if (o.lastContainer && ri === 0) break;
      }
    }
    return "";
  }, { texts: opts.texts, ariaWords: opts.ariaWords || [], lastContainer: !!opts.lastContainer }).catch(() => "");
  return hit || "";
}

/** True when an exact-text leaf is visible in scope. Flat evaluate. */
async function leafVisible(scope: Page | Frame, texts: string[]): Promise<boolean> {
  return scope.evaluate((wants: string[]) => {
    const els = document.querySelectorAll("button,a,div,span,li,p,h1,h2,h3");
    for (let i = 0; i < els.length; i++) {
      const h = els[i] as HTMLElement;
      if (h.children.length !== 0) continue;
      const t = ((h as HTMLElement).innerText || "").trim();
      for (let w = 0; w < wants.length; w++) {
        if (t !== wants[w]) continue;
        const style = window.getComputedStyle(h);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const r = h.getBoundingClientRect();
        if (r.width > 4 && r.height > 4) return true;
      }
    }
    return false;
  }, texts).catch(() => false);
}

/** Bring the canvas back to the page top, where the whole el6 chain lives
 *  (the add strip sits at the extreme bottom of this same document). */
async function el6CanvasTop(page: Page, frame: Frame): Promise<void> {
  await frame.evaluate(() => {
    window.scrollTo(0, 0);
  }).catch(() => undefined);
  await page.waitForTimeout(250).catch(() => undefined);
}

/** Page-coordinate box of the first match (DOM order) that sits inside the
 *  canvas viewport; off-viewport matches (the bottom add strip) are skipped
 *  so the chain always talks to the element the figure shows. */
async function el6InViewBox(
  page: Page,
  frame: Frame,
  sel: string,
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  const vp = page.viewportSize();
  const vh = vp?.height ?? 900;
  const loc = frame.locator(sel);
  const n = await loc.count().catch(() => 0);
  for (let i = 0; i < n; i++) {
    const b = await loc.nth(i).boundingBox().catch(() => null);
    if (!b || b.width < 2 || b.height < 2) continue;
    if (b.y < 0 || b.y + b.height > vh) continue;
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  }
  return null;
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

const EL6_ADD_HANDLE_SEL = 'li.elementor-editor-element-setting.elementor-editor-element-add[title="Add Container"]:visible, li.elementor-editor-element-setting.elementor-editor-element-add[aria-label="Add Container"]:visible';

/** Park the mouse on the first editable container so its toolbar slides out
 *  (the "+" handle is display:none until the host element hovers), then find
 *  the revealed "+" (Add Container) handle. Clicking it when asked adds the
 *  fresh container the rest of the chain works inside. */
async function el6AddHandle(
  page: Page,
  frame: Frame,
  click: boolean,
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  const host =
    (await el6InViewBox(page, frame, ".elementor-element.e-con.e-empty")) ??
    (await el6InViewBox(page, frame, ".elementor-element.e-con"));
  if (host) {
    await page.mouse.move(host.x + host.width / 2, host.y + Math.min(60, host.height / 2), { steps: 5 }).catch(() => undefined);
    await page.waitForTimeout(500).catch(() => undefined);
  }
  let box: { x: number; y: number; width: number; height: number } | null = null;
  for (let i = 0; i < 10 && !box; i++) {
    box = await el6InViewBox(page, frame, EL6_ADD_HANDLE_SEL);
    if (!box) await page.waitForTimeout(250).catch(() => undefined);
  }
  if (box) {
    if (click) await el6ClickAt(page, box);
    else await el6HoverAt(page, box);
  }
  return box;
}

/** How far the six-photo chain is applied on the (warm) page: 0 fresh,
 *  1 fresh container added, 2 layout dialog open, 3 structure picker open,
 *  4 column created. Flat evaluate (no nested helpers: __name throws). */
async function el6Stage(frame: Frame): Promise<number> {
  return frame.evaluate(() => {
    const vh = window.innerHeight;
    const adds = document.querySelectorAll("div.elementor-first-add > div.elementor-icon.eicon-plus");
    let seen = 0;
    for (let i = 0; i < adds.length; i++) {
      const r = adds[i].getBoundingClientRect();
      if (r.width > 2 && r.height > 2 && r.top >= -2 && r.bottom <= vh + 2) seen++;
    }
    if (seen >= 2) return 4;
    const presets = document.querySelectorAll("button.e-con-preset");
    for (let i = 0; i < presets.length; i++) {
      const r = presets[i].getBoundingClientRect();
      if (r.width > 2 && r.height > 2 && r.top >= -2 && r.bottom <= vh + 2) return 3;
    }
    const picker = document.querySelector(".e-con-select-type");
    if (picker) {
      const r = picker.getBoundingClientRect();
      if (r.width > 2 && r.height > 2 && r.top >= -2 && r.bottom <= vh + 2) return 2;
    }
    const areas = document.querySelectorAll("button.elementor-add-section-area-button.elementor-add-section-button");
    for (let i = 0; i < areas.length; i++) {
      const r = areas[i].getBoundingClientRect();
      if (r.width < 2) continue;
      if (window.scrollY + r.top < 1500) return 1;
    }
    return 0;
  }).catch(() => 0);
}

/** Apply the earlier clicks of the chain until the page reaches `want`.
 *  On a warm page that is one click; from a fresh page it replays them all,
 *  so a single-step recapture still builds the right state. */
async function el6Advance(page: Page, frame: Frame, want: number): Promise<void> {
  let stage = await el6Stage(frame);
  for (let guard = 0; guard < 6 && stage < want; guard++) {
    if (stage === 0) {
      await el6AddHandle(page, frame, true);
    } else if (stage === 1) {
      const b = await el6InViewBox(page, frame, 'button.elementor-add-section-area-button.elementor-add-section-button[aria-label="Add New Container"]');
      if (b) await el6ClickAt(page, b);
    } else if (stage === 2) {
      const b = await el6InViewBox(page, frame, "button.flex-preset-button");
      if (b) await el6ClickAt(page, b);
    } else {
      const b = await el6InViewBox(page, frame, "button.e-con-preset:has-text('Direction Column')");
      if (b) await el6ClickAt(page, b);
    }
    const next = await el6Stage(frame);
    if (next <= stage) break;
    stage = next;
  }
}

/** Each figure shows the element the reader must click, highlighted in its
 *  natural state: the prepare applies earlier chain clicks, then hovers the
 *  current target and leaves the pointer there for the capture. */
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
        // Nothing to apply yet: just reveal the toolbar and hover the "+"
        // (Add Container) handle. The click happens in the next step.
        await el6AddHandle(page, frame, false);
        break;
      }
      case "open-widget-area": {
        await el6Advance(page, frame, 1);
        const b = await el6InViewBox(page, frame, 'button.elementor-add-section-area-button.elementor-add-section-button[aria-label="Add New Container"]');
        if (b) await el6HoverAt(page, b);
        break;
      }
      case "pick-flexbox": {
        await el6Advance(page, frame, 2);
        const b = await el6InViewBox(page, frame, "button.flex-preset-button");
        if (b) await el6HoverAt(page, b);
        break;
      }
      case "pick-structure": {
        await el6Advance(page, frame, 3);
        const b = await el6InViewBox(page, frame, "button.e-con-preset:has-text('Direction Column')");
        if (b) await el6HoverAt(page, b);
        break;
      }
      case "open-widget-picker": {
        await el6Advance(page, frame, 4);
        const b = await el6InViewBox(page, frame, "div.elementor-first-add > div.elementor-icon.eicon-plus");
        if (b) await el6HoverAt(page, b);
        break;
      }
      case "show-widgets": {
        // Apply the previous click (the column "+" opens the widget picker),
        // then hover the Heading tile in the side panel (main page document).
        await el6Advance(page, frame, 4);
        const add = await el6InViewBox(page, frame, "div.elementor-first-add > div.elementor-icon.eicon-plus");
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

/** Measure the box of the first visible leaf matching exact text (or
 *  aria/title words as fallback), optionally scoped to a root or the last
 *  container. Flat evaluate (no nested helpers: __name-wrapped throws). */
async function boxForLeafText(
  scope: Page | Frame,
  opts: { texts: string[]; ariaWords?: string[]; lastContainer?: boolean; rootSel?: string },
): Promise<{ left: number; top: number; width: number; height: number } | null> {
  return scope.evaluate((o: { texts: string[]; ariaWords: string[]; lastContainer: boolean; rootSel: string }) => {
    const roots: ParentNode[] = [document];
    if (o.rootSel) {
      const root = document.querySelector(o.rootSel);
      if (!root) return null;
      roots.unshift(root);
    } else if (o.lastContainer) {
      const cons = document.querySelectorAll("section,[data-element_type='container'],.e-con");
      if (cons.length > 0) roots.unshift(cons[cons.length - 1]);
    }
    let fallback: { left: number; top: number; width: number; height: number } | null = null;
    for (let ri = 0; ri < roots.length; ri++) {
      const els = roots[ri].querySelectorAll("button,a,div,span,li,i,p");
      for (let i = 0; i < els.length; i++) {
        const h = els[i] as HTMLElement;
        const style = window.getComputedStyle(h);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const r = h.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        const t = (h.innerText || "").trim();
        const a = (((h.getAttribute("aria-label") || "") + " " + (h.getAttribute("title") || "")).trim()).toLowerCase();
        let exact = false;
        for (let w = 0; w < o.texts.length; w++) {
          if (t === o.texts[w]) { exact = true; break; }
        }
        if (exact) return { left: r.left, top: r.top, width: r.width, height: r.height };
        if (!fallback) {
          for (let w = 0; w < o.ariaWords.length; w++) {
            if (a.indexOf(o.ariaWords[w]) !== -1) {
              fallback = { left: r.left, top: r.top, width: r.width, height: r.height };
              break;
            }
          }
        }
      }
      if (fallback && (o.lastContainer || o.rootSel) && ri === 0) return fallback;
    }
    return fallback;
  }, { texts: opts.texts, ariaWords: opts.ariaWords || [], lastContainer: !!opts.lastContainer, rootSel: opts.rootSel || "" }).catch(() => null) as Promise<{ left: number; top: number; width: number; height: number } | null>;
}

/** boxForLeafText inside the preview iframe, mapped to page coordinates. */
async function boxForLeafTextIn(
  frame: Frame | null,
  opts: { texts: string[]; ariaWords?: string[]; lastContainer?: boolean },
  page: Page,
): Promise<{ left: number; top: number; width: number; height: number } | null> {
  if (!frame) return null;
  const r = await boxForLeafText(frame, opts);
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
    let sel: string | null = null;
    if (stepKey === "add-container") sel = 'li.elementor-editor-element-setting.elementor-editor-element-add[title="Add Container"]:visible, li.elementor-editor-element-setting[aria-label="Add Container"]:visible';
    else if (stepKey === "open-widget-area") sel = 'button.elementor-add-section-area-button.elementor-add-section-button[aria-label="Add New Container"]';
    else if (stepKey === "pick-flexbox") sel = "button.flex-preset-button:has-text('Flexbox')";
    else if (stepKey === "pick-structure") sel = "button.e-con-preset:has-text('Direction Column')";
    else if (stepKey === "open-widget-picker") sel = "div.elementor-first-add > div.elementor-icon.eicon-plus";
    if (sel) {
      const loc = frame.locator(sel).first();
      if (await loc.isVisible().catch(() => false)) {
        const b = await loc.boundingBox();
        if (b) box = { left: b.x, top: b.y, width: b.width, height: b.height };
      }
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
