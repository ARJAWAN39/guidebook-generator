import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";
import { closeFloatingStructurePanel, dismissBlockingModals, ensureEditorBootedFast, resetEditorWorkspace, stabilizeCanvasAnimations } from "./editor-recovery";
import { aiClickTargetWithVision } from "../ai/vision-annotator";

export interface El4Diagnostics {
  stepKey: string;
  heroKind?: string;
  isHeroZone?: boolean;
  heroDocTop?: number;
  selectedPanelTitle?: string;
  chooseImageVisible?: boolean;
  mediaModalOpen?: boolean;
  spinnerActive?: boolean;
  mediaThumbnailsTotal?: number;
  mediaThumbnailsLoaded?: number;
  retriedMediaAjax?: boolean;
  notes: string[];
}

const el4DiagByPage = new WeakMap<object, El4Diagnostics>();
const el4HeroModeByPage = new WeakMap<object, "hero-widget" | "hero-background" | "page-widget">();

export function getLastEl4Diagnostics(page: Page): El4Diagnostics | undefined {
  return el4DiagByPage.get(page);
}

/**
 * Section 3 Elementor 4 — Change images (section-3-elementor-4.ts).
 * Scroll-search a replaceable photo widget, open the media library on the
 * Media Library tab, pick a replacement. The Select button is shown but
 * never clicked; restore reloads to discard the unsaved change.
 */

export const EL4_SECTION_TITLE = "9. Change Images";

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

export function isEl4Step(step: PlanStep): boolean {
  if (step.id.startsWith("el4-")) return true;
  const h = identityHaystack(step);
  if (/wp-login|visit site|view site|live public website|edit\.php|upload\.php|nav-menus|editor overview|el1-|el2-|el3-|el5-|el6-|el7-|el8-|el9-|el10-|el11-/i.test(h)) return false;
  return /change images|hero image|media library|pick.*image|choose image/i.test(`${step.title} ${step.sectionTitle}`);
}

function el4Step(id: string, stepNumber: number, title: string, instruction: string, action: PlanStep["action"],
  highlightSelectors: string[], labels: string[], calloutNote: string): PlanStep {
  return {
    id: `el4-${id}`, stepNumber, sectionTitle: EL4_SECTION_TITLE, title, instruction,
    urlPath: "post.php?post=24&action=elementor", action,
    highlightSelectors, labels,
    figureCaption: `Figure ${stepNumber} — ${title}`, calloutNote,
  };
}

export const buildEl4Steps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps = [
    el4Step("select-image", i++, "Select the Hero Image", "Click the large hero image [Hero Image] on the canvas to select it. Then click Choose Image [Media Library] in the side panel.",
      "click", ["#elementor-preview-iframe"], ["Hero Image"], "The image toolbar appears above it."),
    el4Step("open-library", i++, "Open the Media Library", "To add a brand-new photo, use Upload files. If the photo is already on the site, click Media Library [Media Library] and pick it there.",
      "click", ["#elementor-preview-iframe"], ["Media Library"], "Pick from existing uploads first."),
    el4Step("pick-image", i++, "Pick a Replacement", "Click any thumbnail to choose it, then click Select [Select Button] to insert it. Nothing goes live until you click Publish.",
      "click", ["#elementor-preview-iframe"], ["Select Button"], "Select inserts the photo in the editor; Publish is still required."),
  ];
  return { steps, nextIndex: i };
};

async function editorFrame(page: Page) {
  const el = await page.$("#elementor-preview-iframe");
  if (!el) return null;
  return el.contentFrame().catch(() => null);
}

export async function waitForEl4Stable(page: Page): Promise<void> {
  await ensureEditorBootedFast(page, 15000);
  await page.waitForTimeout(250);
}

/** Wait until the editor canvas has fully loaded: every visible photo
 *  complete with real pixels, so figures never show gray placeholder bars. */
export async function waitForEl4CanvasLoaded(page: Page): Promise<void> {
  const frame = await editorFrame(page);
  if (!frame) return;
  for (let t = 0; t < 30; t++) {
    const st = await frame.evaluate(() => {
      const imgs = document.querySelectorAll("img");
      let incomplete = 0;
      let blank = 0;
      let total = 0;
      for (let i = 0; i < imgs.length; i++) {
        const im = imgs[i] as HTMLImageElement;
        const r = im.getBoundingClientRect();
        if (r.width < 50 || r.height < 50) continue;
        total++;
        if (!im.complete) incomplete++;
        else if (im.naturalWidth < 10) blank++;
      }
      return { incomplete, blank, total };
    }).catch(() => ({ incomplete: 0, blank: 0, total: 0 }));
    if (st.incomplete === 0 && st.blank === 0) {
      process.stdout.write(`[section-3-elementor-4:canvas-loaded] ${st.total} photos ready\n`);
      return;
    }
    await page.waitForTimeout(500).catch(() => undefined);
  }
  process.stdout.write(`[section-3-elementor-4:canvas-loaded] timed out waiting\n`);
}

/** Wait up to 25s until WordPress Insert Media / Media Library finishes AJAX loading:
 *  `.spinner.is-active` must be hidden AND real thumbnail pixels (`naturalWidth > 10`) decoded
 *  (ERR-005 guard: never screenshot a blank white Media Library with a grey loading spinner dot!). */
async function waitForEl4MediaLibraryLoaded(
  page: Page,
  diag: El4Diagnostics,
): Promise<{ total: number; loaded: number; spinnerActive: boolean }> {
  let retriedAjax = false;
  for (let w = 0; w < 50; w++) {
    const state = await page
      .evaluate(() => {
        const modal = document.querySelector(".media-modal") as HTMLElement | null;
        if (!modal) return { open: false, spinnerActive: false, total: 0, loaded: 0, emptyMsg: false };
        const spinners = modal.querySelectorAll(".spinner.is-active, .attachments-browser .spinner");
        let spinnerActive = false;
        for (let s = 0; s < spinners.length; s++) {
          const sp = spinners[s] as HTMLElement;
          const cs = window.getComputedStyle(sp);
          const r = sp.getBoundingClientRect();
          if (
            (sp.classList.contains("is-active") || parseFloat(cs.opacity || "0") > 0.1) &&
            cs.display !== "none" &&
            cs.visibility !== "hidden" &&
            r.width > 2 &&
            r.height > 2
          ) {
            spinnerActive = true;
            break;
          }
        }
        const items = modal.querySelectorAll(".attachments-wrapper li.attachment, ul.attachments li.attachment");
        let total = 0;
        let loaded = 0;
        for (let i = 0; i < items.length; i++) {
          const li = items[i] as HTMLElement;
          const lr = li.getBoundingClientRect();
          if (lr.width < 20 || lr.height < 20) continue;
          total++;
          const im = li.querySelector("img") as HTMLImageElement | null;
          if (im && im.complete && im.naturalWidth > 10) loaded++;
        }
        const noMedia = modal.querySelector(".no-media:not(.hidden)") as HTMLElement | null;
        const emptyMsg = Boolean(noMedia && noMedia.getBoundingClientRect().height > 10);
        return { open: true, spinnerActive, total, loaded, emptyMsg };
      })
      .catch(() => ({ open: false, spinnerActive: false, total: 0, loaded: 0, emptyMsg: false }));

    diag.mediaModalOpen = state.open;
    diag.spinnerActive = state.spinnerActive;
    diag.mediaThumbnailsTotal = state.total;
    diag.mediaThumbnailsLoaded = state.loaded;

    if (state.open && !state.spinnerActive && (state.loaded > 0 || state.emptyMsg)) {
      return { total: state.total, loaded: state.loaded, spinnerActive: false };
    }

    // At ~10s, if AJAX stalled or hit a transient 503 on shared WP hosting, toggle Upload -> Media Library once to re-query
    if (w === 20 && state.open && state.loaded === 0 && !retriedAjax) {
      retriedAjax = true;
      diag.retriedMediaAjax = true;
      diag.notes.push("Media Library had 0 loaded thumbnails after 10s; toggling Upload -> Media Library to retry AJAX");
      const upTab = page.locator("#menu-item-upload, .media-menu-item:has-text('Upload')").first();
      const libTab = page.locator("#menu-item-browse, .media-menu-item:has-text('Media Library')").first();
      if (await upTab.isVisible({ timeout: 800 }).catch(() => false)) {
        await upTab.click({ timeout: 2000 }).catch(() => undefined);
        await page.waitForTimeout(450).catch(() => undefined);
      }
      if (await libTab.isVisible({ timeout: 800 }).catch(() => false)) {
        await libTab.click({ timeout: 2000 }).catch(() => undefined);
        await page.waitForTimeout(600).catch(() => undefined);
      }
    }

    await page.waitForTimeout(500).catch(() => undefined);
  }
  diag.notes.push(
    `Media Library wait timed out after 25s (total=${diag.mediaThumbnailsTotal ?? 0}, loaded=${diag.mediaThumbnailsLoaded ?? 0}, spinner=${diag.spinnerActive})`,
  );
  return {
    total: diag.mediaThumbnailsTotal ?? 0,
    loaded: diag.mediaThumbnailsLoaded ?? 0,
    spinnerActive: Boolean(diag.spinnerActive),
  };
}

export async function prepareEl4Step(page: Page, stepKey: string): Promise<void> {
  const diag: El4Diagnostics = { stepKey, notes: [] };
  el4DiagByPage.set(page, diag);
  await waitForEl4Stable(page);
  await closeFloatingStructurePanel(page, `el4:${stepKey}`);
  await dismissBlockingModals(page, `el4:${stepKey}`);
  await stabilizeCanvasAnimations(page);
  if (stepKey === "select-image") {
    await waitForEl4CanvasLoaded(page);
  }
  try {
    const frame = await editorFrame(page);
    if (!frame) return;
    if (await page.locator("#elementor-panel-page-menu").isVisible({ timeout: 400 }).catch(() => false)) {
      await page.locator("#elementor-panel-header-add-button").click({ timeout: 1500 }).catch(() => undefined);
      await page.waitForTimeout(250);
    }
    if (stepKey === "select-image" || stepKey === "open-library" || stepKey === "pick-image") {
      // Only run the full top-to-bottom lazy-image wakeup sweep on 9.1 (select-image)
      // or when no hero has been tagged yet — saves ~20s across 9.2 and 9.3.
      const alreadyTagged =
        stepKey !== "select-image" &&
        (await frame.evaluate(() => Boolean(document.querySelector("[data-el4hero='1']"))).catch(() => false));
      if (!alreadyTagged) {
        const scrollMax = await frame.evaluate(() => {
          const el = (document.scrollingElement || document.documentElement) as HTMLElement;
          return Math.max(0, el.scrollHeight - window.innerHeight);
        }).catch(() => 0);
        for (let s = 0; s <= 4; s++) {
          await frame.evaluate(({ m, step }) => {
            const el = (document.scrollingElement || document.documentElement) as HTMLElement;
            el.scrollTop = Math.round((m * step) / 4);
          }, { m: scrollMax, step: s }).catch(() => undefined);
          await page.waitForTimeout(250).catch(() => undefined);
        }
        await frame.evaluate(() => {
          const el = (document.scrollingElement || document.documentElement) as HTMLElement;
          el.scrollTop = 0;
        }).catch(() => undefined);
        await page.waitForTimeout(250).catch(() => undefined);
        process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] canvas scroll-through max=${scrollMax}\n`);
      }
      // ERR-004 Hero-Zone Priority (docTop < 680px):
      // 1. Editable Image Widget inside the top Hero section (docTop < 680px, excluding header/footer logos)
      // 2. Top Hero Section/Container Background Image (docTop < 680px — e.g. Multico's truck banner!)
      // 3. Fallback Image Widget lower on the page ONLY if the hero has neither an image widget nor a background photo
      const hero = await frame.evaluate(() => {
        const old = document.querySelectorAll("[data-el4hero='1']");
        for (let i = 0; i < old.length; i++) old[i].removeAttribute("data-el4hero");
        const scroller = (document.scrollingElement || document.documentElement) as HTMLElement;
        scroller.scrollTop = 0;

        let heroWidget: Element | null = null;
        let heroWidgetArea = 0;
        let heroWidgetId = "";
        let heroWidgetSrc = "";
        let heroWidgetTop = 0;

        let buriedHeroWidget: Element | null = null;
        let buriedHeroWidgetArea = 0;
        let buriedHeroWidgetId = "";
        let buriedHeroWidgetSrc = "";
        let buriedHeroWidgetTop = 0;

        let pageWidget: Element | null = null;
        let pageWidgetArea = 0;
        let pageWidgetId = "";
        let pageWidgetSrc = "";
        let pageWidgetTop = 0;

        const widgets = document.querySelectorAll("[data-widget_type='image.default'], .elementor-widget-image");
        for (let i = 0; i < widgets.length; i++) {
          const wEl = widgets[i] as HTMLElement;
          if (wEl.closest("header, footer, nav, .elementor-location-header, .elementor-location-footer, [data-elementor-type='header'], [data-elementor-type='footer']")) {
            continue;
          }
          const photo = wEl.querySelector("img") as HTMLImageElement | null;
          if (!photo || !photo.complete || photo.naturalWidth < 10) continue;
          const r = photo.getBoundingClientRect();
          if (r.width < 200 || r.height < 100) continue;
          const docTop = r.top + window.scrollY;
          const area = r.width * r.height;
          const wid = wEl.getAttribute("data-id") || "";
          const src = ((photo.src || "").split("/").pop() || "").split("?")[0];

          // ERR-020: detect decorative watermarks (low opacity / pointer-events:none) or
          // images buried underneath overlapping hero text containers so canvas clicks don't miss.
          const wCs = window.getComputedStyle(wEl);
          const pCs = window.getComputedStyle(photo);
          const isFaintOrNonInteractive =
            parseFloat(wCs.opacity || "1") < 0.45 ||
            parseFloat(pCs.opacity || "1") < 0.45 ||
            wCs.pointerEvents === "none" ||
            pCs.pointerEvents === "none";
          let isBuried = isFaintOrNonInteractive;
          if (!isBuried && r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth) {
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) as HTMLElement | null;
            if (hit && !wEl.contains(hit) && hit !== wEl) {
              isBuried = true;
            }
          }

          if (docTop >= -20 && docTop < 680) {
            if (!isBuried) {
              if (area > heroWidgetArea) {
                heroWidgetArea = area;
                heroWidget = photo;
                heroWidgetId = wid;
                heroWidgetSrc = src;
                heroWidgetTop = Math.round(docTop);
              }
            } else if (area > buriedHeroWidgetArea) {
              buriedHeroWidgetArea = area;
              buriedHeroWidget = photo;
              buriedHeroWidgetId = wid;
              buriedHeroWidgetSrc = src;
              buriedHeroWidgetTop = Math.round(docTop);
            }
          } else if (!isFaintOrNonInteractive && area > pageWidgetArea) {
            pageWidgetArea = area;
            pageWidget = photo;
            pageWidgetId = wid;
            pageWidgetSrc = src;
            pageWidgetTop = Math.round(docTop);
          }
        }

        let bg: Element | null = null;
        let bgTop = Number.POSITIVE_INFINITY;
        let bgId = "";
        let bgSrc = "";
        const secs = document.querySelectorAll("[data-element_type='section'][data-id], [data-element_type='container'][data-id]");
        for (let i = 0; i < secs.length; i++) {
          const h = secs[i] as HTMLElement;
          if (h.closest("header, footer, .elementor-location-header, .elementor-location-footer, [data-elementor-type='header'], [data-elementor-type='footer']")) continue;
          let bi = window.getComputedStyle(h).backgroundImage || "";
          if (bi === "none" || bi.indexOf("url(") === -1) {
            const ov = h.querySelector(
              ":scope > .elementor-background-overlay, :scope > .elementor-background-slideshow .elementor-background-slideshow__slide__image, [class*='background-slideshow'] [style*='background-image']",
            ) as HTMLElement | null;
            if (ov) bi = window.getComputedStyle(ov).backgroundImage || "";
          }
          if (bi === "none" || bi.indexOf("url(") === -1) continue;
          const r = h.getBoundingClientRect();
          if (r.width < 300 || r.height < 200) continue;
          const docTop = r.top + window.scrollY;
          if (docTop < bgTop) {
            bgTop = Math.round(docTop);
            bg = h;
            bgId = h.getAttribute("data-id") || "";
            const m = bi.match(/url\(["']?([^"')]+)["']?\)/);
            bgSrc = m ? ((m[1].split("/").pop() || "").split("?")[0]) : "";
          }
        }

        let el: Element | null = null;
        let kind = "none";
        let mode: "hero-widget" | "hero-background" | "page-widget" = "hero-widget";
        let id = "";
        let src = "";
        let docTop = 0;

        if (heroWidget) {
          el = heroWidget;
          kind = "widget";
          mode = "hero-widget";
          id = heroWidgetId;
          src = heroWidgetSrc;
          docTop = heroWidgetTop;
        } else if (bg && bgTop < 680) {
          el = bg;
          kind = "background";
          mode = "hero-background";
          id = bgId;
          src = bgSrc;
          docTop = bgTop;
        } else if (pageWidget) {
          el = pageWidget;
          kind = "widget";
          mode = "page-widget";
          id = pageWidgetId;
          src = pageWidgetSrc;
          docTop = pageWidgetTop;
        } else if (buriedHeroWidget) {
          // Only layered/watermark image available in hero; select via Elementor $e / Structure panel below.
          el = buriedHeroWidget;
          kind = "widget";
          mode = "hero-widget";
          id = buriedHeroWidgetId;
          src = buriedHeroWidgetSrc;
          docTop = buriedHeroWidgetTop;
        } else if (bg) {
          el = bg;
          kind = "background";
          mode = "hero-background";
          id = bgId;
          src = bgSrc;
          docTop = bgTop;
        }

        if (el) {
          (el as HTMLElement).scrollIntoView({ behavior: "instant", block: mode === "hero-background" ? "start" : "center", inline: "nearest" });
          try { ((el as HTMLElement).dataset as Record<string, string>).el4hero = "1"; } catch { /* ignore */ }
          (document as unknown as { __el4hero?: Element }).__el4hero = el;
        }
        return { kind, mode, id, src, docTop };
      }).catch(() => ({ kind: "unknown", mode: "hero-widget" as const, id: "", src: "", docTop: -1 }));
      el4HeroModeByPage.set(page, hero.mode);
      diag.heroKind = hero.kind;
      diag.isHeroZone = hero.mode !== "page-widget";
      diag.heroDocTop = hero.docTop;
      process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] hero kind=${hero.kind} mode=${hero.mode} docTop=${hero.docTop} id=${hero.id} src=${hero.src}\n`);
      await page.waitForTimeout(700).catch(() => undefined);
      if (hero.kind === "widget" || hero.kind === "background") {
        // Wait for the scrolled position to settle: layout shifts while lazy
        // content loads, and a click measured mid-shift misses the photo.
        let rect: { left: number; top: number; width: number; height: number; vw: number; vh: number } | null = null;
        for (let t = 0; t < 6; t++) {
          const cur = await frame.evaluate(() => {
            const doc = document as unknown as { __el4hero?: Element };
            const heroEl = (doc.__el4hero || document.querySelector("[data-el4hero='1']")) as HTMLElement | null;
            if (!heroEl) return null;
            const b = heroEl.getBoundingClientRect();
            return { left: Math.round(b.left), top: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height), vw: window.innerWidth, vh: window.innerHeight };
          }).catch(() => null);
          if (!cur) break;
          const inView = cur.left < cur.vw && cur.top < cur.vh && cur.left + cur.width > 0 && cur.top + cur.height > 0;
          if (!inView) {
            await frame.evaluate(() => {
              const doc = document as unknown as { __el4hero?: Element };
              const heroEl = (doc.__el4hero || document.querySelector("[data-el4hero='1']")) as HTMLElement | null;
              if (heroEl) heroEl.scrollIntoView({ block: "center", inline: "nearest" });
            }).catch(() => undefined);
            await page.waitForTimeout(400).catch(() => undefined);
            continue;
          }
          if (rect && rect.left === cur.left && rect.top === cur.top && rect.width === cur.width && rect.height === cur.height) { rect = cur; break; }
          rect = cur;
          await page.waitForTimeout(400).catch(() => undefined);
        }
        if (rect) process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] settled left=${rect.left} top=${rect.top} w=${rect.width} h=${rect.height} vw=${rect.vw} vh=${rect.vh}\n`);
        else process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] hero lost after scroll\n`);
        // Frame has no mouse API: offset into page coordinates and click.
        const off = await page.evaluate(() => {
          const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
          if (!f) return null;
          const r = f.getBoundingClientRect();
          return { left: r.left, top: r.top };
        }).catch(() => null);
        const readSel = async (): Promise<{ type: string; widget: string; panel: string }> => {
          const sel = await frame.evaluate(() => {
            const ed = document.querySelector(".elementor-element-editable");
            const host = ed ? (ed.closest("[data-element_type]") as HTMLElement | null) : null;
            return {
              type: host ? (host.getAttribute("data-element_type") || "?") : "none",
              widget: host ? (host.getAttribute("data-widget_type") || "") : "",
            };
          }).catch(() => ({ type: "unknown", widget: "" }));
          const panel = await page.evaluate(() => {
            const t = document.querySelector("#elementor-panel-header-title");
            return t ? ((((t as HTMLElement).innerText || "").trim().slice(0, 40) || "empty")) : "no-panel-title";
          }).catch(() => "unknown");
          return { type: sel.type, widget: sel.widget, panel };
        };
        if (off && rect && hero.kind === "widget") {
          // Click widget edit pencil if available, otherwise click the photo center.
          if (hero.id) {
            const w = frame.locator(`[data-id="${hero.id}"]`).first();
            await w.hover({ timeout: 2000 }).catch(() => undefined);
            const pencil = w.locator(".elementor-editor-element-edit").first();
            if (await pencil.isVisible({ timeout: 800 }).catch(() => false)) {
              await pencil.click({ timeout: 2000 }).catch(() => undefined);
              await page.waitForTimeout(400).catch(() => undefined);
            }
          }
          let s = await readSel();
          if (!/image/i.test(s.panel) && !/image/i.test(s.widget)) {
            await page.mouse.click(off.left + rect.left + rect.width / 2, off.top + rect.top + rect.height / 2).catch(() => undefined);
            await page.waitForTimeout(500).catch(() => undefined);
            s = await readSel();
          }
          // ERR-020: If overlapping hero text intercepted the canvas click (leaving the panel on
          // Widgets/Elements), select the exact Image widget via Elementor's $e API or Structure tree.
          if (!/image/i.test(s.panel) && hero.id) {
            const apiSelected = await page
              .evaluate((targetId: string) => {
                const w = window as unknown as {
                  elementor?: { getContainer?: (id: string) => unknown };
                  $e?: { run?: (cmd: string, args: { container: unknown }) => void };
                };
                const container = w.elementor?.getContainer?.(targetId);
                if (container && w.$e?.run) {
                  try {
                    w.$e.run("document/elements/select", { container });
                    return "e-api";
                  } catch {
                    // fall through
                  }
                }
                return "none";
              }, hero.id)
              .catch(() => "none");
            if (apiSelected === "e-api") {
              await page.waitForTimeout(500).catch(() => undefined);
              s = await readSel();
              process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] selected via $e API panel="${s.panel}"\n`);
            }
          }
          if (!/image/i.test(s.panel)) {
            // Structure (Navigator) fallback: open Structure, expand containers, click the first Image item
            const structToggle = page
              .locator("header button[aria-label='Structure'], header button[aria-label='Navigator'], #elementor-panel-footer-navigator")
              .first();
            if (await structToggle.isVisible({ timeout: 800 }).catch(() => false)) {
              await structToggle.click({ timeout: 2000 }).catch(() => undefined);
              await page.waitForTimeout(450).catch(() => undefined);
            }
            const structClicked = await page
              .evaluate(() => {
                const nav = (document.querySelector("#elementor-navigator") ||
                  Array.from(document.querySelectorAll("aside, section, div")).find(
                    (el) => ((el as HTMLElement).innerText || "").includes("Structure") && el.getBoundingClientRect().width > 180 && el.getBoundingClientRect().width < 460,
                  )) as HTMLElement | null;
                if (!nav) return "no-nav";
                // Expand collapsed top containers so nested Image items appear in the tree
                const expanders = nav.querySelectorAll(".elementor-navigator__item .elementor-navigator__element__list-toggle, [aria-expanded='false']");
                for (let i = 0; i < Math.min(expanders.length, 6); i++) {
                  (expanders[i] as HTMLElement).click();
                }
                const items = nav.querySelectorAll(".elementor-navigator__element-image .elementor-navigator__item, .elementor-navigator__item, [role='treeitem']");
                for (let i = 0; i < items.length; i++) {
                  const row = items[i] as HTMLElement;
                  const txt = (row.innerText || "").trim().toLowerCase();
                  if (txt === "image" || txt.startsWith("image\n") || row.closest(".elementor-navigator__element-image")) {
                    row.click();
                    return "clicked-image-row";
                  }
                }
                return "no-image-row";
              })
              .catch(() => "err");
            await page.waitForTimeout(500).catch(() => undefined);
            s = await readSel();
            process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] structure fallback=${structClicked} panel="${s.panel}"\n`);
          }
          diag.selectedPanelTitle = s.panel;
          process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] widget select selected=${s.type}/${s.widget} panel="${s.panel}"\n`);
        } else if (off && rect) {
          // Banner: select the section/container itself via its own Elementor edit
          // handle (clicking inside a section hits child widgets like Accordion/Heading).
          let selectedSection = false;
          if (hero.id) {
            const secLoc = frame.locator(`[data-id="${hero.id}"]`).first();
            await secLoc.hover({ timeout: 2000 }).catch(() => undefined);
            await page.waitForTimeout(250).catch(() => undefined);
            const handleClicked = await frame.evaluate((targetId: string) => {
              const sec = document.querySelector(`[data-id="${targetId}"]`) as HTMLElement | null;
              if (!sec) return "no-sec";
              const handle = (
                sec.querySelector(":scope > .elementor-element-overlay .elementor-editor-element-edit") ||
                sec.querySelector(":scope > .elementor-editor-section-settings .elementor-editor-element-edit") ||
                sec.querySelector(":scope > .elementor-editor-container-settings .elementor-editor-element-edit")
              ) as HTMLElement | null;
              if (!handle) return "no-handle";
              handle.click();
              return "clicked";
            }, hero.id).catch(() => "err");
            await page.waitForTimeout(500).catch(() => undefined);
            const s = await readSel();
            process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] section handle=${handleClicked} selected=${s.type}/${s.widget} panel="${s.panel}"\n`);
            if (s.type === "section" || s.type === "container" || /edit (section|container)/i.test(s.panel)) {
              selectedSection = true;
            }
          }
          if (!selectedSection) {
            // Fallback: sample click points that hit ONLY heroEl itself (never child widgets).
            const target = await frame.evaluate(() => {
              const doc = document as unknown as { __el4hero?: Element };
              const heroEl = (doc.__el4hero || document.querySelector("[data-el4hero='1']")) as HTMLElement | null;
              if (!heroEl) return null;
              const r = heroEl.getBoundingClientRect();
              const rows = [0.85, 0.7, 0.5, 0.3, 0.15];
              const cols = [0.5, 0.35, 0.65, 0.2, 0.8];
              const points: { x: number; y: number }[] = [];
              let checked = 0;
              let textHits = 0;
              let noHost = 0;
              let wrongHost = 0;
              for (const ry of rows) {
                for (const cx of cols) {
                  const x = r.left + r.width * cx;
                  const y = r.top + r.height * ry;
                  checked++;
                  const top = document.elementFromPoint(x, y) as HTMLElement | null;
                  if (!top) continue;
                  if (top.closest("h1,h2,h3,h4,h5,h6,p,a,button")) { textHits++; continue; }
                  const host = top.closest("[data-element_type]") as HTMLElement | null;
                  if (!host) { noHost++; continue; }
                  if (host !== heroEl) { wrongHost++; continue; }
                  points.push({ x, y });
                  if (points.length >= 4) break;
                }
                if (points.length >= 4) break;
              }
              return { points, dbg: { checked, textHits, noHost, wrongHost } };
            }).catch(() => null);
            if (off && target && target.points.length > 0) {
              process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] sampled ${target.points.length} points (checked=${target.dbg.checked} text=${target.dbg.textHits} nohost=${target.dbg.noHost} wronghost=${target.dbg.wrongHost})\n`);
              for (let i = 0; i < Math.min(target.points.length, 3); i++) {
                const p = target.points[i];
                await page.mouse.click(off.left + p.x, off.top + p.y).catch(() => undefined);
                await page.waitForTimeout(500).catch(() => undefined);
                const s = await readSel();
                process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] click #${i} selected=${s.type}/${s.widget} panel="${s.panel}"\n`);
                if (s.type === "section" || s.type === "container") break;
              }
            } else {
              process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] no direct section click point (off=${off ? "ok" : "none"} checked=${target ? target.dbg.checked : -1})\n`);
            }
          }
        } else {
          process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] no click: settled=${rect ? "ok" : "none"} off=${off ? "ok" : "none"}\n`);
        }
      }
      // Close the Structure/navigator popup when open: it covers the photo
      // and makes the figure look unprofessional. Runs before any modal
      // opens, so its close button cannot be confused with the modal's.
      const structClosed = await page.evaluate(() => {
        const cands = document.querySelectorAll("button, [role='button']");
        for (let i = 0; i < cands.length; i++) {
          const b = cands[i] as HTMLElement;
          const aria = ((b.getAttribute("aria-label") || "").trim()).toLowerCase();
          const title = ((b.getAttribute("title") || "").trim()).toLowerCase();
          const txt = (b.innerText || "").trim();
          const cls = ((b.className || "") as unknown as string).toString().toLowerCase();
          const icon = b.querySelector("i,svg");
          const ic = icon ? (((icon as HTMLElement).className || "") as unknown as string).toString().toLowerCase() : "";
          const isClose = aria === "close" || title === "close" || txt === "×" || txt === "x" || txt === "Close" || cls.indexOf("close") !== -1 || ic.indexOf("close") !== -1;
          if (!isClose) continue;
          let node: HTMLElement | null = b;
          let ok = false;
          for (let d = 0; d < 6 && node; d++) {
            const t = node.innerText || "";
            if (t.indexOf("Structure") !== -1 && t.length < 8000) { ok = true; break; }
            node = node.parentElement;
          }
          if (!ok) continue;
          const r = b.getBoundingClientRect();
          if (r.width < 4 || r.height < 4) continue;
          b.click();
          return "clicked";
        }
        return "none-open";
      }).catch(() => "probe-failed");
      if (structClosed !== "none-open") {
        process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] structure popup=${structClosed}\n`);
        await page.waitForTimeout(300).catch(() => undefined);
      }
      if (hero.kind === "background" && (stepKey === "select-image" || stepKey === "open-library" || stepKey === "pick-image")) {
        // Banner photos have no image control on the Layout/Content tab: open Style > Background
        // on 9.1 as well so Choose Image + the hero banner thumbnail is visibly shown in the left panel!
        const styleTab = page.locator('.elementor-panel-navigation-tab[data-tab="style"]').first();
        const tabVisible = await styleTab.isVisible().catch(() => false);
        if (tabVisible) {
          await styleTab.click({ timeout: 5000 }).catch(() => undefined);
          await page.waitForTimeout(700).catch(() => undefined);
          process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] style tab clicked via data-tab\n`);
        } else {
          const tabProbe = await page.evaluate(() => {
            const panel = document.querySelector("#elementor-panel");
            if (!panel) return { tabs: [] as string[], clicked: "no-panel" };
            const tabs: string[] = [];
            let clicked = "none";
            const all = panel.querySelectorAll("div,button,a,span");
            for (let i = 0; i < all.length; i++) {
              const el = all[i] as HTMLElement;
              if (el.children.length !== 0) continue;
              const t = ((el as HTMLElement).innerText || "").trim();
              if (t !== "Content" && t !== "Style" && t !== "Advanced") continue;
              tabs.push(t + "|" + ((el.className || "").toString().slice(0, 60)));
              if (t === "Style" && clicked === "none") {
                const r = el.getBoundingClientRect();
                if (r.width > 4 && r.height > 4) {
                  el.click();
                  clicked = "style:" + ((el.className || "").toString().slice(0, 60));
                } else clicked = "style-hidden";
              }
            }
            return { tabs, clicked };
          }).catch(() => ({ tabs: [] as string[], clicked: "probe-failed" }));
          process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] style tabs=${JSON.stringify(tabProbe.tabs).slice(0, 300)} clicked=${tabProbe.clicked}\n`);
          await page.waitForTimeout(700).catch(() => undefined);
        }
        const mediaSel = ".elementor-control-media__preview, .elementor-control-media__replace, .elementor-control-media-area, button:has-text('Choose Image')";
        const chooseNow = await page.locator(mediaSel).first().isVisible().catch(() => false);
        if (!chooseNow) {
          const bgProbe = await page.evaluate(() => {
            const panel = document.querySelector("#elementor-panel");
            if (!panel) return "no-panel";
            const bgHdr = panel.querySelector(".elementor-control-section_background .elementor-panel-heading") as HTMLElement | null;
            if (bgHdr) { bgHdr.click(); return "section_background"; }
            const all = panel.querySelectorAll("div,span");
            for (let i = 0; i < all.length; i++) {
              const el = all[i] as HTMLElement;
              if (el.children.length !== 0) continue;
              if (((el as HTMLElement).innerText || "").trim() !== "Background") continue;
              const r = el.getBoundingClientRect();
              if (r.width < 4 || r.height < 4) continue;
              el.click();
              return "background:" + ((el.className || "").toString().slice(0, 60));
            }
            return "not-found";
          }).catch(() => "probe-failed");
          await page.waitForTimeout(500).catch(() => undefined);
          let reopened = await page.locator(mediaSel).first().isVisible().catch(() => false);
          if (!reopened) {
            const ovHdr = page.locator(".elementor-control-section_background_overlay .elementor-panel-heading").first();
            if (await ovHdr.isVisible({ timeout: 500 }).catch(() => false)) {
              await ovHdr.click({ timeout: 2000 }).catch(() => undefined);
              await page.waitForTimeout(400).catch(() => undefined);
              reopened = await page.locator(mediaSel).first().isVisible().catch(() => false);
            }
          }
          process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] background heading clicked=${bgProbe} choose-image visible=${reopened}\n`);
        } else {
          process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] choose-image already visible after style tab\n`);
        }
      }
    }
    await dismissBlockingModals(page, `el4:pre-modal:${stepKey}`);
    if (stepKey === "open-library" || stepKey === "pick-image") {
      // If Media Library modal is ALREADY open from 9.2 when entering 9.3, reuse it directly!
      const alreadyOpen = await page
        .evaluate(() => {
          const m = document.querySelector(".media-modal") as HTMLElement | null;
          if (!m) return false;
          const cs = window.getComputedStyle(m);
          const r = m.getBoundingClientRect();
          return cs.display !== "none" && cs.visibility !== "hidden" && r.width > 200 && r.height > 200;
        })
        .catch(() => false);

      if (!alreadyOpen) {
        const replaceTool = page.locator(".elementor-control-media__preview, .elementor-control-media__replace, .elementor-control-media-area").first();
        const chooseBtn = page.locator("button:has-text('Choose Image')").first();
        const divVisible = await replaceTool.isVisible().catch(() => false);
        const btnVisible = await chooseBtn.isVisible().catch(() => false);
        let chooseVisible = divVisible || btnVisible;
        diag.chooseImageVisible = chooseVisible;
        process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] choose-image visible=${chooseVisible} via=${divVisible ? "media-div" : "button"}\n`);
        if (chooseVisible) {
          if (divVisible) await replaceTool.click({ timeout: 5000 }).catch(() => undefined);
          else await chooseBtn.click({ timeout: 5000 }).catch(() => undefined);
          await page.waitForTimeout(900).catch(() => undefined);
        } else {
          // Closed-Loop AI Teacher fallback if a custom theme/widget renamed the Choose Image control
          const aiClick = await aiClickTargetWithVision(
            page,
            `el4-teach-choose-${stepKey}`,
            "Open Choose Image / Media Library",
            "Click the Choose Image thumbnail preview or button in the left Elementor panel to open the WordPress Insert Media modal.",
            "Choose Image",
          );
          if (aiClick.clicked) {
            chooseVisible = true;
            diag.notes.push(`AI Teacher opened Choose Image (${aiClick.reason || ""})`);
          }
        }
        const libTab = page.locator("#menu-item-browse, .media-menu-item:has-text('Media Library')").first();
        const libVisible = await libTab.isVisible({ timeout: 3000 }).catch(() => false);
        if (libVisible) {
          await libTab.click({ timeout: 5000 }).catch(() => undefined);
          await page.waitForTimeout(500).catch(() => undefined);
        }
        process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] media library tab visible=${libVisible}\n`);
      }

      // ERR-005 hard gate: wait until spinner disappears AND real image thumbnails decode!
      const libReady = await waitForEl4MediaLibraryLoaded(page, diag);
      process.stdout.write(
        `[section-3-elementor-4:prepare:${stepKey}] media thumbnails total=${libReady.total} loaded=${libReady.loaded} spinner=${libReady.spinnerActive}\n`,
      );
      if (stepKey === "pick-image" && libReady.total > 0) {
        const picked = await page.evaluate(() => {
          const thumbs = document.querySelectorAll(".attachments-wrapper li.attachment, ul.attachments li.attachment");
          for (let i = 0; i < thumbs.length; i++) {
            const img = thumbs[i].querySelector("img") as HTMLImageElement | null;
            if (img && img.complete && img.naturalWidth > 10) {
              const name = (thumbs[i].getAttribute("data-id") || thumbs[i].textContent || "").trim().slice(0, 60);
              return { index: i, name };
            }
          }
          if (thumbs.length > 0) {
            const name = (thumbs[0].getAttribute("data-id") || thumbs[0].textContent || "").trim().slice(0, 60);
            return { index: 0, name };
          }
          return null;
        }).catch(() => null);
        if (picked) {
          await page.locator(".attachments-wrapper li.attachment, ul.attachments li.attachment").nth(picked.index).click({ timeout: 5000 }).catch(() => undefined);
          await page.waitForTimeout(400).catch(() => undefined);
          process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] picked thumbnail #${picked.index} "${picked.name}"\n`);
        }
      }
    }
  } catch {
    // Non-fatal.
  }
}

/** Close the Media Library modal and reset workspace in-place (<150ms, ZERO reload).
 *  Select is never clicked, so no image swap was applied to discard. */
export async function restoreEl4Step(page: Page, stepKey: string): Promise<void> {
  try {
    if (stepKey === "pick-image") {
      await page.keyboard.press("Escape").catch(() => undefined);
      await page.waitForTimeout(200);
      await resetEditorWorkspace(page, { tag: "el4:restore:final" });
    } else if (stepKey === "open-library") {
      // Keep the Media Library modal open across 9.2 -> 9.3 so 9.3 doesn't have to reopen it!
      await page.waitForTimeout(100);
    }
  } catch {
    // Non-fatal.
  }
}

export interface El4AnnotationResult {
  count: number;
  labels: string[];
  updatedInstruction?: string;
  updatedTitle?: string;
}

export async function annotateEl4Step(page: Page, stepKey: string): Promise<El4AnnotationResult> {
  if (stepKey === "select-image") {
    await waitForEl4CanvasLoaded(page);
  }
  const heroMode = el4HeroModeByPage.get(page) || "hero-widget";
  const labels: Record<string, string> = {
    "select-image": heroMode === "page-widget" ? "Change Image" : heroMode === "hero-background" ? "Hero Banner" : "Hero Image",
    "open-library": "Media Library",
    "pick-image": "Select Button",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-3-elementor-4: unknown step "${stepKey}"`);
  let updatedInstruction: string | undefined;
  let updatedTitle: string | undefined;
  if (stepKey === "select-image") {
    if (heroMode === "hero-background") {
      updatedTitle = "Select the Hero Banner";
      updatedInstruction =
        "Hover near the top of the hero banner [Hero Banner] and click the middle Edit Section/Container icon, then open the Style tab on the left and click Choose Image under Background.";
    } else if (heroMode === "page-widget") {
      updatedTitle = "Select a Page Image";
      updatedInstruction =
        "Click the image [Change Image] on the canvas to select it, then click Choose Image in the left panel.";
    }
  }
  let box: { left: number; top: number; width: number; height: number } | null = null;
  if (stepKey === "select-image") {
    // Box what was actually selected: largest photo widget, or the hero
    // section when the banner is a background image (gx homepage).
    const frame = await editorFrame(page);
    if (frame) {
      // Bring the exact hero tagged by prepareEl4Step into view first; fall back to scan.
      await frame.evaluate(() => {
        const doc = document as unknown as { __el4hero?: Element };
        const tagged = (doc.__el4hero || document.querySelector("[data-el4hero='1']")) as HTMLElement | null;
        if (tagged && tagged.isConnected) {
          tagged.scrollIntoView({ block: "center", inline: "nearest" });
          return;
        }
        let best: HTMLElement | null = null;
        let bestArea = 0;
        const widgets = document.querySelectorAll("[data-widget_type='image.default'], .elementor-widget-image");
        for (let i = 0; i < widgets.length; i++) {
          const photo = widgets[i].querySelector("img") as HTMLImageElement | null;
          if (!photo || !photo.complete || photo.naturalWidth < 10) continue;
          const b = photo.getBoundingClientRect();
          if (b.width < 200 || b.height < 100) continue;
          const area = b.width * b.height;
          if (area > bestArea) { bestArea = area; best = photo; }
        }
        if (!best) {
          let bgTop = Number.POSITIVE_INFINITY;
          const secs = document.querySelectorAll("[data-element_type='section'][data-id], [data-element_type='container'][data-id]");
          for (let i = 0; i < secs.length; i++) {
            const h = secs[i] as HTMLElement;
            if (h.closest("header, footer, .elementor-location-header, .elementor-location-footer")) continue;
            const bi = window.getComputedStyle(h).backgroundImage || "";
            if (bi === "none" || bi.indexOf("url(") === -1) continue;
            const b = h.getBoundingClientRect();
            if (b.width < 300 || b.height < 200) continue;
            const docTop = b.top + window.scrollY;
            if (docTop < bgTop) { bgTop = docTop; best = h; }
          }
        }
        if (best) (best as HTMLElement).scrollIntoView({ block: "center", inline: "nearest" });
      }).catch(() => undefined);
      await page.waitForTimeout(500).catch(() => undefined);
      const r = await frame.evaluate(() => {
        const doc = document as unknown as { __el4hero?: Element };
        const tagged = (doc.__el4hero || document.querySelector("[data-el4hero='1']")) as HTMLElement | null;
        if (tagged && tagged.isConnected) {
          const b = tagged.getBoundingClientRect();
          if (b.width >= 100 && b.height >= 60) {
            return { left: b.left, top: b.top, width: b.width, height: b.height };
          }
        }
        let img: { left: number; top: number; width: number; height: number; area: number } | null = null;
        const widgets = document.querySelectorAll("[data-widget_type='image.default'], .elementor-widget-image");
        for (let i = 0; i < widgets.length; i++) {
          const photo = widgets[i].querySelector("img") as HTMLImageElement | null;
          if (!photo || !photo.complete || photo.naturalWidth < 10) continue;
          const b = photo.getBoundingClientRect();
          if (b.width < 200 || b.height < 100) continue;
          const area = b.width * b.height;
          if (!img || area > img.area) img = { left: b.left, top: b.top, width: b.width, height: b.height, area };
        }
        if (img) return img;
        let bg: { left: number; top: number; width: number; height: number; docTop: number } | null = null;
        const secs = document.querySelectorAll("[data-element_type='section'][data-id], [data-element_type='container'][data-id]");
        for (let i = 0; i < secs.length; i++) {
          const h = secs[i] as HTMLElement;
          if (h.closest("header, footer, .elementor-location-header, .elementor-location-footer")) continue;
          const bi = window.getComputedStyle(h).backgroundImage || "";
          if (bi === "none" || bi.indexOf("url(") === -1) continue;
          const b = h.getBoundingClientRect();
          if (b.width < 300 || b.height < 200) continue;
          const docTop = b.top + window.scrollY;
          if (!bg || docTop < bg.docTop) bg = { left: b.left, top: b.top, width: b.width, height: b.height, docTop };
        }
        return bg;
      }).catch(() => null) as { left: number; top: number; width: number; height: number } | null;
      if (r) {
        const off = await page.evaluate(() => {
          const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
          if (!f) return null;
          const b = f.getBoundingClientRect();
          return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
        }).catch(() => null);
        if (off) {
          // Reserve top margin (74px) on full-bleed hero background banners so an exterior downward arrow fits cleanly above the border (ERR-001)
          const isFullBanner = heroMode === "hero-background" && r.width > 500;
          const left = Math.max(off.left + 12, r.left + off.left);
          const top = Math.max(off.top + (isFullBanner ? 74 : 12), r.top + off.top);
          const right = Math.min(off.right - 12, r.left + off.left + r.width);
          const bottom = Math.min(off.bottom - 12, r.top + off.top + r.height);
          if (right > left + 20 && bottom > top + 20) {
            box = { left, top, width: right - left, height: bottom - top };
          }
        }
      }
    }
  } else if (stepKey === "open-library") {
    // Box the "Media Library" tab (#menu-item-browse) inside the open Insert Media modal
    // (NEVER the entire 1400x900 .media-modal, which wraps the whole screen!).
    const found = await page.evaluate(() => {
      const tabSels = [
        "#menu-item-browse",
        ".media-router .media-menu-item.active",
        ".media-router .media-menu-item",
      ];
      for (let s = 0; s < tabSels.length; s++) {
        const els = document.querySelectorAll(tabSels[s]);
        for (let i = 0; i < els.length; i++) {
          const el = els[i] as HTMLElement;
          if (tabSels[s] === ".media-router .media-menu-item" && (el.innerText || "").indexOf("Media Library") === -1) {
            continue;
          }
          const st = window.getComputedStyle(el);
          const r = el.getBoundingClientRect();
          if (st.display !== "none" && st.visibility !== "hidden" && r.width >= 20 && r.height >= 16) {
            return { left: r.left, top: r.top, width: r.width, height: r.height };
          }
        }
      }
      const chooseCands = document.querySelectorAll(".elementor-control-media__preview, .elementor-control-media-area, button");
      for (let i = 0; i < chooseCands.length; i++) {
        const el = chooseCands[i] as HTMLElement;
        if (el.tagName.toLowerCase() === "button" && (el.innerText || "").indexOf("Choose Image") === -1) continue;
        const st = window.getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (st.display !== "none" && st.visibility !== "hidden" && r.width >= 20 && r.height >= 16) {
          return { left: r.left, top: r.top, width: r.width, height: r.height };
        }
      }
      return null;
    }).catch(() => null);
    box = found as { left: number; top: number; width: number; height: number } | null;
  } else {
    // Box the modal's Select button (the action that inserts the chosen
    // photo into the editor), then the chosen thumbnail as fallback.
    const found = await page.evaluate(() => {
      const selectBtn = document.querySelector(".media-button-select, .media-button-insert") as HTMLElement | null;
      if (selectBtn) {
        const st = window.getComputedStyle(selectBtn);
        const r = selectBtn.getBoundingClientRect();
        if (st.display !== "none" && st.visibility !== "hidden" && r.width >= 10 && r.height >= 10) {
          return { left: r.left, top: r.top, width: r.width, height: r.height };
        }
      }
      const btns = document.querySelectorAll(".media-modal button");
      for (let i = 0; i < btns.length; i++) {
        const el = btns[i] as HTMLElement;
        const txt = (el.innerText || "").trim();
        if (txt !== "Select" && txt !== "Insert Media") continue;
        const st = window.getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (st.display !== "none" && st.visibility !== "hidden" && r.width >= 10 && r.height >= 10) {
          return { left: r.left, top: r.top, width: r.width, height: r.height };
        }
      }
      const chosen = document.querySelector(".attachments-wrapper li.attachment.selected") as HTMLElement | null;
      if (chosen) {
        const st = window.getComputedStyle(chosen);
        const r = chosen.getBoundingClientRect();
        if (st.display !== "none" && st.visibility !== "hidden" && r.width >= 10 && r.height >= 10) {
          return { left: r.left, top: r.top, width: r.width, height: r.height };
        }
      }
      const thumbs = document.querySelectorAll(".attachments-wrapper li.attachment");
      if (thumbs.length > 0) {
        const el = thumbs[0] as HTMLElement;
        const st = window.getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (st.display !== "none" && st.visibility !== "hidden" && r.width >= 10 && r.height >= 10) {
          return { left: r.left, top: r.top, width: r.width, height: r.height };
        }
      }
      return null;
    }).catch(() => null);
    box = found as { left: number; top: number; width: number; height: number } | null;
  }
  if (!box) return { count: 0, labels: [] };
  // A box fully outside the viewport would photograph as "no annotation":
  // fail loudly instead so the step records a reason.
  const vp = page.viewportSize();
  const vw = vp?.width ?? 1280;
  const vh = vp?.height ?? 800;
  if (box.left >= vw || box.top >= vh || box.left + box.width <= 0 || box.top + box.height <= 0) {
    process.stdout.write(`[section-3-elementor-4:annotate:${stepKey}] box off-screen, failing loudly\n`);
    return { count: 0, labels: [] };
  }
  let full = { left: box.left, top: box.top, width: box.width, height: box.height, right: box.left + box.width, bottom: box.top + box.height };
  for (let draw = 0; draw < 2; draw++) {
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
      const panelEl = document.querySelector("#elementor-panel") as HTMLElement | null;
      const panelRight = panelEl ? Math.round(panelEl.getBoundingClientRect().right) : 0;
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
      } else if (b.left - 104 >= Math.max(4, panelRight + 8)) {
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
      }
      if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
    }
  }, { b: full });
    if (draw === 0 && stepKey === "select-image") {
      // Re-verify ONLY the tagged [data-el4hero='1'] element (ERR-004 guard: never drift onto an About Us widget!)
      await page.waitForTimeout(350).catch(() => undefined);
      const reframe = await editorFrame(page);
      const re = reframe ? await reframe.evaluate(() => {
        const doc = document as unknown as { __el4hero?: Element };
        const tagged = (doc.__el4hero || document.querySelector("[data-el4hero='1']")) as HTMLElement | null;
        if (!tagged || !tagged.isConnected) return null;
        const b = tagged.getBoundingClientRect();
        if (b.width < 100 || b.height < 60) return null;
        return { left: b.left, top: b.top, width: b.width, height: b.height };
      }).catch(() => null) : null;
      const reoff = await page.evaluate(() => {
        const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
        if (!f) return null;
        const b = f.getBoundingClientRect();
        return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
      }).catch(() => null);
      if (re && reoff) {
        const isFullBanner = heroMode === "hero-background" && re.width > 500;
        const nLeft = Math.max(reoff.left + 12, re.left + reoff.left);
        const nTop = Math.max(reoff.top + (isFullBanner ? 74 : 12), re.top + reoff.top);
        const nRight = Math.min(reoff.right - 12, re.left + reoff.left + re.width);
        const nBot = Math.min(reoff.bottom - 12, re.top + reoff.top + re.height);
        const drift = Math.hypot(nLeft - full.left, nTop - full.top);
        if (drift > 40 && nRight > nLeft + 20 && nBot > nTop + 20) {
          full = { left: nLeft, top: nTop, width: nRight - nLeft, height: nBot - nTop, right: nRight, bottom: nBot };
          continue;
        }
      }
    }
    break;
  }
  return { count: 1, labels: [label], updatedInstruction, updatedTitle };
}

export async function captureEl4Screenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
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

export interface El4RenderArgs {
  domain: string;
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

export function renderChangeImagesSection(args: El4RenderArgs): string {
  const { steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 9. Change Images\n\n`;
  md += `Swap photos without touching layout: select, browse, replace.\n\n`;
  const keys = ["select-image", "open-library", "pick-image"];
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el4-${keys[i]}`);
    const label = step?.step.labels?.join(" + ") || keys[i];
    md += `### 9.${i + 1} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, `9.${i + 1}`) || missingNote;
  }
  return md;
}

export const el4Section: SectionModule = {
  id: "section-3-elementor-4",
  title: "Change Images",
  guideTitle: "9. Change Images",
  tocLine: `- [9. Change Images](#9-change-images)`,
  takes: [{ key: "steps", slot: "el4", match: (s) => isEl4Step(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderChangeImagesSection({
      domain: ctx.domain,
      steps: taken.steps,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildEl4Steps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isEl4Step(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isEl4Step(s.step));
  },
};
