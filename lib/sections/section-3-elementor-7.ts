import type { Frame, Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";
import {
  closeFloatingStructurePanel,
  dismissBlockingModals,
  ensureEditorBootedFast,
  resetEditorWorkspace,
  stabilizeCanvasAnimations,
} from "./editor-recovery";

/**
 * Section 3 Elementor 7 — Duplicate a section
 * (section-3-elementor-7.ts). Three figures follow one human flow: pick a
 * section, right-click it and choose Duplicate, then confirm the twin sits
 * directly under the original. Each figure shows the element the reader
 * must click: prepare replays the earlier clicks and boxes exactly its own
 * target, then the last restore reloads to discard the unsaved copy.
 *
 * Field check 2026-10-18: Elementor's context menu renders in the OUTER
 * editor page (not the preview iframe) at the click point, and it targets
 * the element under the cursor. Right-clicking child content opens the
 * child's menu and duplicates the child, so the prepare hit-tests for a
 * point whose closest editor element is the section itself.
 */

export const EL7_SECTION_TITLE = "12. Duplicate a Section";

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
    el7Step("select-section", i++, "Section to Duplicate", "Click any section on the canvas [Page Section] to select the block you want to copy.",
      "click", ["#elementor-preview-iframe"], ["Page Section"], "Any content section works — pick the one you want to reuse."),
    el7Step("duplicate-section", i++, "Duplicate Option", "Right-click the section and choose Duplicate [Duplicate Action]. An identical twin appears directly below it.",
      "click", ["#elementor-preview-iframe"], ["Duplicate Action"], "Fastest way to repeat a styled block."),
    el7Step("verify-copy", i++, "Duplicated Section", "Confirm the duplicated section [Section Copy] sits directly under the original.",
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
  await ensureEditorBootedFast(page, 15000);
  await page.waitForTimeout(250);
}

/** Remember duplicated twin ID per page so restoreEl7Step deletes only the copy in-place (zero reload). */
const el7TwinIdByPage = new WeakMap<object, string>();

/** Page-coordinate viewport bounds (what the screenshot can show). */
function el7Viewport(page: Page): { width: number; height: number } {
  const vp = page.viewportSize();
  return { width: vp?.width ?? 1280, height: vp?.height ?? 900 };
}

/** Offset of the preview iframe inside the editor page. */
async function el7FrameOffset(page: Page): Promise<{ left: number; top: number } | null> {
  return page.evaluate(() => {
    const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
    if (!f) return null;
    const r = f.getBoundingClientRect();
    return { left: r.left, top: r.top };
  }).catch(() => null);
}

interface El7Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Top-level sections/containers in the canvas, DOM order. Strictly visible
 *  (no display/visibility/opacity-hidden ancestor) and big enough to be the
 *  block a reader would call a section. */
async function el7TopLevelSections(frame: Frame): Promise<Array<El7Box & { id: string }>> {
  return frame.evaluate(() => {
    const out: Array<{ id: string; x: number; y: number; width: number; height: number }> = [];
    const els = document.querySelectorAll(".elementor-element.e-parent, .elementor-element.e-con:not(.e-con-child), .elementor-section");
    for (let i = 0; i < els.length; i++) {
      const el = els[i] as HTMLElement;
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
      // An empty container left over from an earlier edit is not the block a
      // reader would pick to duplicate; prefer a real content section.
      if (el.classList.contains("e-empty")) continue;
      if (el.closest(".elementor-location-header, .elementor-location-footer, header, footer")) continue;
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
      const r = el.getBoundingClientRect();
      if (r.width < 300 || r.height < 160) continue;
      out.push({ id: el.getAttribute("data-id") || "", x: r.x, y: r.y, width: r.width, height: r.height });
    }
    return out;
  }).catch(() => [] as Array<El7Box & { id: string }>);
}

/** Scroll the canvas instantly so the section's top sits `top` px below the canvas top (ERR-007). */
async function el7ScrollSection(frame: Frame, id: string, top: number): Promise<void> {
  await frame.evaluate((o: { id: string; top: number }) => {
    const el = document.querySelector('[data-id="' + o.id + '"]') as HTMLElement | null;
    if (!el) return;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: Math.max(0, window.scrollY + r.top - o.top), behavior: "instant" as ScrollBehavior });
  }, { id, top }).catch(() => undefined);
}

async function el7SectionBox(frame: Frame, id: string): Promise<El7Box | null> {
  return frame.evaluate((sid: string) => {
    const el = document.querySelector('[data-id="' + sid + '"]') as HTMLElement | null;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return null;
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, id).catch(() => null);
}

/** Remove any stale target stamps, then stamp the section annotate must box. */
async function el7TagSection(frame: Frame, id: string, tag: string): Promise<void> {
  await frame.evaluate((o: { id: string; tag: string }) => {
    const stale = document.querySelectorAll("[data-el7-target]");
    for (let i = 0; i < stale.length; i++) stale[i].removeAttribute("data-el7-target");
    const el = document.querySelector('[data-id="' + o.id + '"]');
    if (el) el.setAttribute("data-el7-target", o.tag);
  }, { id, tag }).catch(() => undefined);
}

/** A page-space point inside the section whose closest editor element is the
 *  section itself. Right-clicking a child's pixel opens the child's menu and
 *  duplicates the child instead of the section (field check 2026-10-18). */
async function el7HitPoint(frame: Frame, id: string): Promise<{ x: number; y: number } | null> {
  return frame.evaluate((sid: string) => {
    const el = document.querySelector('[data-id="' + sid + '"]') as HTMLElement | null;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const rel: Array<[number, number]> = [
      [0.5, 80], [0.55, 24], [0.7, 40], [0.3, 60], [0.85, 80], [0.15, 80],
      [0.5, 140], [0.5, 0.5], [0.95, 0.5], [0.05, 0.9],
    ];
    for (let i = 0; i < rel.length; i++) {
      const px = r.x + r.width * rel[i][0];
      const py = r.y + (rel[i][1] <= 1 ? r.height * rel[i][1] : rel[i][1]);
      if (px < 2 || py < 2 || px > window.innerWidth - 2 || py > window.innerHeight - 2) continue;
      const at = document.elementFromPoint(px, py) as HTMLElement | null;
      let cur: HTMLElement | null = at;
      let owner: HTMLElement | null = null;
      for (let k = 0; k < 8 && cur; k++) {
        if (cur.classList && cur.classList.contains("elementor-element")) {
          owner = cur;
          break;
        }
        cur = cur.parentElement;
      }
      if (owner && owner.getAttribute("data-id") === sid) return { x: px, y: py };
    }
    return null;
  }, id).catch(() => null);
}

/** Visible context menu state in the outer editor page, if open. */
async function el7MenuState(page: Page): Promise<{ menu: El7Box; item: El7Box } | null> {
  return page.evaluate(() => {
    // Elementor keeps the dialog node around after closing it, so scan every
    // menu node and accept only the visible one.
    const menus = document.querySelectorAll(".elementor-context-menu");
    for (let i = 0; i < menus.length; i++) {
      const m = menus[i] as HTMLElement;
      const cs = window.getComputedStyle(m);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) continue;
      const r = m.getBoundingClientRect();
      if (r.width < 20 || r.height < 20) continue;
      const d = m.querySelector(".elementor-context-menu-list__item-duplicate") as HTMLElement | null;
      if (!d) continue;
      const dr = d.getBoundingClientRect();
      if (dr.width < 20 || dr.height < 10) continue;
      return {
        menu: { x: r.x, y: r.y, width: r.width, height: r.height },
        item: { x: dr.x, y: dr.y, width: dr.width, height: dr.height },
      };
    }
    return null;
  }).catch(() => null);
}

/** Right-click at a page point and wait for the Duplicate menu to be visible. */
async function el7OpenDuplicateMenu(page: Page, point: { x: number; y: number }): Promise<{ menu: El7Box; item: El7Box } | null> {
  await page.mouse.move(point.x, point.y, { steps: 5 }).catch(() => undefined);
  await page.waitForTimeout(250);
  await page.mouse.click(point.x, point.y, { button: "right" });
  for (let i = 0; i < 10; i++) {
    const state = await el7MenuState(page);
    if (state) return state;
    await page.waitForTimeout(200);
  }
  return null;
}

/** Single left click at a page point (the chapter's select action). */
async function el7SelectAt(page: Page, point: { x: number; y: number }): Promise<void> {
  await page.mouse.move(point.x, point.y, { steps: 4 }).catch(() => undefined);
  await page.waitForTimeout(200);
  await page.mouse.click(point.x, point.y);
  await page.waitForTimeout(400);
}

/** Click the visible Duplicate menu item via real DOM .click() first (immune
 *  to headed-window cursor drift), falling back to raw pointer press/release. */
async function el7ClickDuplicate(page: Page, item: El7Box): Promise<boolean> {
  const clickedDom = await page
    .evaluate(() => {
      const tagged = document.querySelector('[data-el7-target="duplicate-section"]') as HTMLElement | null;
      const list: HTMLElement[] = [];
      if (tagged) list.push(tagged);
      const all = document.querySelectorAll(".elementor-context-menu-list__item-duplicate");
      for (let i = 0; i < all.length; i++) {
        if (all[i] !== tagged) list.push(all[i] as HTMLElement);
      }
      for (let i = 0; i < list.length; i++) {
        const el = list[i];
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
        const r = el.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) continue;
        el.click();
        return true;
      }
      return false;
    })
    .catch(() => false);
  if (clickedDom) {
    await page.waitForTimeout(300);
    return true;
  }
  const x = item.x + item.width / 2;
  const y = item.y + item.height / 2;
  await page.mouse.move(x, y, { steps: 4 }).catch(() => undefined);
  await page.waitForTimeout(200);
  await page.mouse.down();
  await page.waitForTimeout(90);
  await page.mouse.up();
  await page.waitForTimeout(500);
  return false;
}

interface El7SectionInfo {
  id: string;
  point: { x: number; y: number };
  box: El7Box;
}

/** Ensure a usable section exists: the first top-level block big enough to
 *  read as a section, scrolled to the canvas top. Returns its id, box and a
 *  page point that right-clicks the section itself. */
async function el7EnsureSection(page: Page, frame: Frame, stepKey: string): Promise<El7SectionInfo | null> {
  await page.keyboard.press("Escape").catch(() => undefined);
  const candidates = await el7TopLevelSections(frame);
  if (candidates.length === 0) {
    process.stdout.write(`[section-3-elementor-7:prepare:${stepKey}] no visible section found on the canvas\n`);
    return null;
  }
  const off = await el7FrameOffset(page);
  if (!off) {
    process.stdout.write(`[section-3-elementor-7:prepare:${stepKey}] editor preview frame offset unavailable\n`);
    return null;
  }
  const frameHeight = el7Viewport(page).height - off.top;
  let chosen = candidates[0];
  for (let i = 0; i < candidates.length; i++) {
    if (candidates[i].height <= frameHeight - 20) {
      chosen = candidates[i];
      break;
    }
  }
  await el7ScrollSection(frame, chosen.id, 160);
  await page.waitForTimeout(350);
  const box = await el7SectionBox(frame, chosen.id);
  if (!box) {
    process.stdout.write(`[section-3-elementor-7:prepare:${stepKey}] section vanished after scrolling\n`);
    return null;
  }
  let point = await el7HitPoint(frame, chosen.id);
  if (!point) {
    // Fallback for full-bleed sections where child containers cover 100% of the section:
    // reveal the section's pink handle bar and right-click its Edit handle (always opens the section's own Duplicate menu!).
    point = await frame
      .evaluate((sid: string) => {
        const el = document.querySelector('[data-id="' + sid + '"]') as HTMLElement | null;
        if (!el) return null;
        const editBtn = el.querySelector(
          ":scope > .elementor-element-overlay .elementor-editor-element-edit, .elementor-editor-element-edit",
        ) as HTMLElement | null;
        if (editBtn) {
          const ov = editBtn.closest(".elementor-element-overlay") as HTMLElement | null;
          if (ov) {
            ov.style.display = "block";
            ov.style.opacity = "1";
            ov.style.visibility = "visible";
          }
          const er = editBtn.getBoundingClientRect();
          if (er.width >= 6 && er.height >= 6) return { x: er.x + er.width / 2, y: er.y + er.height / 2 };
        }
        const r = el.getBoundingClientRect();
        return { x: r.x + Math.min(28, r.width * 0.08), y: r.y + Math.min(24, r.height * 0.15) };
      }, chosen.id)
      .catch(() => null);
  }
  if (!point) {
    process.stdout.write(`[section-3-elementor-7:prepare:${stepKey}] no point on the section targets the section itself\n`);
    return null;
  }
  return { id: chosen.id, point: { x: point.x + off.left, y: point.y + off.top }, box: { x: box.x, y: box.y, width: box.width, height: box.height } };
}

export async function prepareEl7Step(page: Page, stepKey: string): Promise<void> {
  await waitForEl7Stable(page);
  await closeFloatingStructurePanel(page, `el7:${stepKey}`);
  await dismissBlockingModals(page, `el7:${stepKey}`);
  await stabilizeCanvasAnimations(page);
  try {
    const frame = await editorFrame(page);
    if (!frame) {
      process.stdout.write(`[section-3-elementor-7:prepare:${stepKey}] editor preview frame not found\n`);
      return;
    }
    const info = await el7EnsureSection(page, frame, stepKey);
    if (!info) return;

    if (stepKey === "select-section") {
      // Pre-click state: leave the section unselected and box it.
      await el7TagSection(frame, info.id, stepKey);
      return;
    }

    // The chapter selected the section in step 1; replay that, then
    // right-click the same spot so the menu targets the section itself.
    await el7SelectAt(page, info.point);
    let menu = await el7OpenDuplicateMenu(page, info.point);
    if (!menu) {
      // Retry once using the section's top pink edit handle (always opens the section's Duplicate menu).
      const handlePt = await frame
        .evaluate((sid: string) => {
          const el = document.querySelector('[data-id="' + sid + '"]') as HTMLElement | null;
          if (!el) return null;
          const handle = el.querySelector(
            ":scope > .elementor-element-overlay .elementor-editor-element-edit, .elementor-editor-element-edit",
          ) as HTMLElement | null;
          const target = handle || el;
          const r = target.getBoundingClientRect();
          if (r.width < 4 || r.height < 4) return null;
          return { x: r.x + Math.min(r.width / 2, 120), y: r.y + Math.min(r.height / 2, 30) };
        }, info.id)
        .catch(() => null);
      const off = await el7FrameOffset(page);
      if (handlePt && off) {
        menu = await el7OpenDuplicateMenu(page, { x: off.left + handlePt.x, y: off.top + handlePt.y });
      }
    }
    if (!menu) {
      process.stdout.write(`[section-3-elementor-7:prepare:${stepKey}] Duplicate menu did not open\n`);
      return;
    }
    await page.evaluate((pt: { x: number; y: number }) => {
      const stale = document.querySelectorAll("[data-el7-target]");
      for (let i = 0; i < stale.length; i++) stale[i].removeAttribute("data-el7-target");
      // Stamp the row that is actually under the menu point (Elementor keeps
      // a stale hidden dialog node around).
      const at = document.elementFromPoint(pt.x, pt.y) as HTMLElement | null;
      let el: HTMLElement | null = at;
      while (el && !(el.classList && el.classList.contains("elementor-context-menu-list__item-duplicate"))) {
        el = el.parentElement;
      }
      if (el) el.setAttribute("data-el7-target", "duplicate-section");
    }, { x: menu.item.x + menu.item.width / 2, y: menu.item.y + menu.item.height / 2 }).catch(() => undefined);

    if (stepKey === "duplicate-section") {
      // Pre-click state: menu open with Duplicate ready, hovered but unclicked.
      await page.mouse.move(menu.item.x + menu.item.width / 2, menu.item.y + menu.item.height / 2, { steps: 4 }).catch(() => undefined);
      await page.waitForTimeout(300).catch(() => undefined);
      return;
    }

    // verify-copy: perform the duplicate, then show the twin under the original.
    const before = (await el7TopLevelSections(frame)).map((s) => s.id);
    const usedDomClick = await el7ClickDuplicate(page, menu.item);
    let twinId = "";
    let triedMouseFallback = !usedDomClick;
    for (let attempt = 0; attempt < 24 && !twinId; attempt++) {
      const now = await el7TopLevelSections(frame);
      for (let i = 0; i < now.length; i++) {
        if (before.indexOf(now[i].id) === -1) {
          twinId = now[i].id;
          break;
        }
      }
      if (!twinId && attempt === 9 && !triedMouseFallback) {
        triedMouseFallback = true;
        const stillOpen = await el7MenuState(page);
        if (stillOpen) {
          const x = stillOpen.item.x + stillOpen.item.width / 2;
          const y = stillOpen.item.y + stillOpen.item.height / 2;
          await page.mouse.move(x, y, { steps: 4 }).catch(() => undefined);
          await page.waitForTimeout(150).catch(() => undefined);
          await page.mouse.down().catch(() => undefined);
          await page.waitForTimeout(90).catch(() => undefined);
          await page.mouse.up().catch(() => undefined);
        }
      }
      if (!twinId) await page.waitForTimeout(250).catch(() => undefined);
    }
    if (!twinId) {
      process.stdout.write(`[section-3-elementor-7:prepare:${stepKey}] duplicate did not appear under the section\n`);
      return;
    }
    el7TwinIdByPage.set(page, twinId);
    // Leave the original's bottom edge plus exterior-arrow headroom (160px) above the twin.
    await el7ScrollSection(frame, twinId, 160);
    await page.waitForTimeout(450).catch(() => undefined);
    await el7TagSection(frame, twinId, stepKey);
  } catch {
    // Non-fatal; annotate fails loudly with a reason.
  }
}

/** Escape closes the menu; the last step removes only the duplicated twin in-place (<250ms, zero reload). */
export async function restoreEl7Step(page: Page, stepKey: string): Promise<void> {
  try {
    await page.keyboard.press("Escape").catch(() => undefined);
    if (stepKey === "verify-copy") {
      const twinId = el7TwinIdByPage.get(page);
      el7TwinIdByPage.delete(page);
      const frame = await editorFrame(page);
      if (frame && twinId) {
        await frame
          .evaluate((sid: string) => {
            const twin = document.querySelector('[data-id="' + sid + '"]') as HTMLElement | null;
            const rm = twin?.querySelector(
              ":scope > .elementor-element-overlay .elementor-editor-element-remove, .elementor-editor-element-remove",
            ) as HTMLElement | null;
            if (rm) rm.click();
          }, twinId)
          .catch(() => undefined);
        await page.waitForTimeout(250).catch(() => undefined);
      }
      await resetEditorWorkspace(page, { tag: "el7:restore:final" });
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
  // Never run modal dismissal while the right-click Duplicate context menu is open (12.2).
  if (stepKey !== "duplicate-section") {
    await dismissBlockingModals(page, `el7:annotate:${stepKey}`);
  }
  const frame = await editorFrame(page);
  let box: { left: number; top: number; width: number; height: number } | null = null;

  if (stepKey === "duplicate-section") {
    // The context menu lives in the outer editor page at the click point.
    const hit = await page.evaluate(() => {
      const tagged = document.querySelector('[data-el7-target="duplicate-section"]') as HTMLElement | null;
      const candidates: HTMLElement[] = [];
      if (tagged) candidates.push(tagged);
      const items = document.querySelectorAll(".elementor-context-menu-list__item-duplicate");
      for (let i = 0; i < items.length; i++) {
        if (items[i] !== tagged) candidates.push(items[i] as HTMLElement);
      }
      for (let i = 0; i < candidates.length; i++) {
        const el = candidates[i];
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
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }
      return null;
    }).catch(() => null) as El7Box | null;
    if (hit) box = { left: hit.x, top: hit.y, width: hit.width, height: hit.height };
  } else if (frame) {
    const off = await el7FrameOffset(page);
    const tag = stepKey;
    let hit = await frame.evaluate((t: string) => {
      const el = document.querySelector('[data-el7-target="' + t + '"]') as HTMLElement | null;
      if (!el) return null;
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
      if (hidden) return null;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return null;
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }, tag).catch(() => null) as El7Box | null;
    if (!hit) {
      // Stamp lost (re-render): box the topmost fully-visible section, which
      // is the one the prepare scrolled into place (selected / the twin).
      hit = await frame.evaluate(() => {
        const els = document.querySelectorAll(".elementor-element.e-parent, .elementor-element.e-con:not(.e-con-child), .elementor-section");
        for (let i = 0; i < els.length; i++) {
          const el = els[i] as HTMLElement;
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
          if (el.classList.contains("e-empty")) continue;
          if (el.closest(".elementor-location-header, .elementor-location-footer, header, footer")) continue;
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
          const r = el.getBoundingClientRect();
          if (r.width < 300 || r.height < 160) continue;
          // Allow tall sections that extend beyond the viewport; lines below clamp to viewport bounds (ERR-013).
          const visTop = Math.max(0, r.y);
          const visBot = Math.min(window.innerHeight, r.y + r.height);
          if (visBot - visTop < 120) continue;
          return { x: r.x, y: r.y, width: r.width, height: r.height };
        }
        return null;
      }).catch(() => null) as El7Box | null;
    }
    if (hit && off) {
      const vp = el7Viewport(page);
      const isFullWidthSection = hit.width > 500;
      const minTop = isFullWidthSection ? off.top + 74 : off.top + 12;
      const left = Math.max(off.left + 12, hit.x + off.left);
      const top = Math.max(minTop, hit.y + off.top);
      const right = Math.min(vp.width - 12, hit.x + off.left + hit.width);
      const bottom = Math.min(vp.height - 12, hit.y + off.top + hit.height);
      if (right > left + 20 && bottom > top + 20) {
        box = { left, top, width: right - left, height: bottom - top };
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
    process.stdout.write(`[section-3-elementor-7:annotate:${stepKey}] box off-screen, failing loudly\n`);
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
      const isWideSection = b.width > 500;
      if (b.right + 104 <= vw - 4) {
        const ax = Math.round(b.right - 2);
        const ay = Math.max(4, Math.min(cy - 14, vh - 32));
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:100px;height:28px;">'
          + '<line x1="98" y1="14" x2="22" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="98" y1="14" x2="22" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M4,14 L22,5 L22,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
      } else if (isWideSection && b.top - 76 >= 48) {
        // Keep full-width section arrows inside the canvas (above section), never crossing into the left Widget Panel.
        const ax = Math.max(8, Math.min(cx - 14, vw - 36));
        const ay = Math.round(b.top - 74);
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:28px;height:72px;">'
          + '<line x1="14" y1="4" x2="14" y2="54" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="14" y1="4" x2="14" y2="54" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M14,70 L5,52 L23,52 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
      } else if (isWideSection && b.bottom + 76 <= vh - 4) {
        const ax = Math.max(8, Math.min(cx - 14, vw - 36));
        const ay = Math.round(b.bottom + 2);
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:28px;height:72px;">'
          + '<line x1="14" y1="68" x2="14" y2="18" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="14" y1="68" x2="14" y2="18" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M14,2 L5,20 L23,20 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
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
  let md = `## 12. Duplicate a Section\n\n`;
  md += `Repeat a styled block in seconds — no rebuilding.\n\n`;
  const keys = ["select-section", "duplicate-section", "verify-copy"];
  const fallbackLabels = ["Page Section", "Duplicate Action", "Section Copy"];
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el7-${keys[i]}`);
    const label = step?.step.labels?.join(" + ") || fallbackLabels[i];
    md += `### 12.${i + 1} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, `12.${i + 1}`) || missingNote;
  }
  return md;
}

export const el7Section: SectionModule = {
  id: "section-3-elementor-7",
  title: "Duplicate a Section",
  guideTitle: "12. Duplicate a Section",
  tocLine: `- [12. Duplicate a Section](#12-duplicate-a-section)`,
  takes: [{ key: "steps", slot: "el7", match: (s) => isEl7Step(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderDuplicateSection({
      domain: ctx.domain,
      steps: taken.steps,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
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
