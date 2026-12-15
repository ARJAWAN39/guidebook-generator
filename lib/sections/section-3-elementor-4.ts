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
const el4SelectionVerifiedByPage = new WeakMap<object, boolean>();

const EL4_MEDIA_CONTROL_SEL =
  ".elementor-control-media__preview, .elementor-control-media__replace, .elementor-control-media-area, button:has-text('Choose Image')";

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
  if (stepKey === "select-image") {
    el4SelectionVerifiedByPage.set(page, false);
  }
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

    // ERR-021 / 5.3 fix: If the Insert Media modal is ALREADY open from 5.2 (open-library)
    // when entering 5.3 (pick-image), do NOT scroll or click the canvas behind the modal!
    const modalAlreadyOpenAtStart =
      (stepKey === "open-library" || stepKey === "pick-image") &&
      (await page
        .evaluate(() => {
          const m = document.querySelector(".media-modal") as HTMLElement | null;
          if (!m) return false;
          const cs = window.getComputedStyle(m);
          const r = m.getBoundingClientRect();
          return cs.display !== "none" && cs.visibility !== "hidden" && r.width > 200 && r.height > 200;
        })
        .catch(() => false));

    // Fast path for 5.2 (open-library): if 5.1 already selected the image and Choose Image
    // is already visible in #elementor-panel, skip re-hunting/re-clicking the canvas.
    const chooseAlreadyReadyAtStart =
      !modalAlreadyOpenAtStart &&
      (stepKey === "open-library" || stepKey === "pick-image") &&
      (await page.locator(EL4_MEDIA_CONTROL_SEL).first().isVisible({ timeout: 300 }).catch(() => false));

    if (!modalAlreadyOpenAtStart && !chooseAlreadyReadyAtStart) {
      if (await page.locator("#elementor-panel-page-menu").isVisible({ timeout: 400 }).catch(() => false)) {
        await page.locator("#elementor-panel-header-add-button").click({ timeout: 1500 }).catch(() => undefined);
        await page.waitForTimeout(250);
      }
    }
    if (!modalAlreadyOpenAtStart && !chooseAlreadyReadyAtStart && (stepKey === "select-image" || stepKey === "open-library" || stepKey === "pick-image")) {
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
      // ERR-004 + ERR-020 + ERR-021: Collect ranked clickable/desktop-visible candidates across sections
      // (skipping .elementor-hidden-desktop, dimmed/non-clickable ancestors, and nested non-editable templates)
      // so if candidate #1 isn't clickable we immediately move on to another section instead of randomly boxing it.
      type El4Cand = {
        idx: number;
        kind: "widget" | "background";
        mode: "hero-widget" | "hero-background" | "page-widget";
        id: string;
        src: string;
        docTop: number;
      };
      const candidates = await frame.evaluate(() => {
        const old = document.querySelectorAll("[data-el4hero='1'], [data-el4-cand]");
        for (let i = 0; i < old.length; i++) {
          old[i].removeAttribute("data-el4hero");
          old[i].removeAttribute("data-el4-cand");
        }
        const scroller = (document.scrollingElement || document.documentElement) as HTMLElement;
        scroller.scrollTop = 0;

        const activeEditArea = document.querySelector(".elementor-edit-area-active") as HTMLElement | null;
        const pageRoot = (activeEditArea ||
          document.querySelector('.elementor-edit-area, [data-elementor-type="wp-page"], [data-elementor-type="page"]') ||
          document) as Document | HTMLElement;

        type RawCand = {
          el: Element;
          tier: number;
          sortVal: number;
          kind: "widget" | "background";
          mode: "hero-widget" | "hero-background" | "page-widget";
          id: string;
          src: string;
          docTop: number;
        };
        const raw: RawCand[] = [];
        const seenIds: Record<string, boolean> = {};

        const widgets = pageRoot.querySelectorAll("[data-widget_type='image.default'], .elementor-widget-image");
        for (let i = 0; i < widgets.length; i++) {
          const wEl = widgets[i] as HTMLElement;
          if (wEl.closest("header, footer, nav, .elementor-location-header, .elementor-location-footer, [data-elementor-type='header'], [data-elementor-type='footer']")) {
            continue;
          }
          // Skip desktop-hidden / dimmed / non-editable ancestor sections (ERR-021)
          let blockedAncestor = false;
          let anc: HTMLElement | null = wEl.parentElement;
          while (anc && anc !== document.body && anc !== document.documentElement) {
            const cls = ((anc.className || "") as unknown as string).toString();
            if (/\belementor-hidden-desktop\b|\belementor-hidden-widescreen\b|\belementor-hidden-laptop\b/.test(cls)) {
              blockedAncestor = true;
              break;
            }
            const acs = window.getComputedStyle(anc);
            const aop = parseFloat(acs.opacity || "1");
            if (acs.display === "none" || acs.visibility === "hidden" || (!Number.isNaN(aop) && aop < 0.45) || acs.pointerEvents === "none") {
              blockedAncestor = true;
              break;
            }
            if (anc !== activeEditArea && anc.hasAttribute("data-elementor-id") && !anc.classList.contains("elementor-edit-area-active")) {
              const dt = (anc.getAttribute("data-elementor-type") || "").toLowerCase();
              if ((dt && dt !== "wp-page" && dt !== "page") || (activeEditArea && activeEditArea.contains(anc))) {
                blockedAncestor = true;
                break;
              }
            }
            anc = anc.parentElement;
          }
          if (blockedAncestor) continue;
          const selfCls = ((wEl.className || "") as unknown as string).toString();
          if (/\belementor-hidden-desktop\b|\belementor-hidden-widescreen\b|\belementor-hidden-laptop\b/.test(selfCls)) continue;

          const photo = wEl.querySelector("img") as HTMLImageElement | null;
          if (!photo || !photo.complete || photo.naturalWidth < 10) continue;
          const r = photo.getBoundingClientRect();
          if (r.width < 200 || r.height < 100) continue;
          const docTop = Math.round(r.top + window.scrollY);
          const area = r.width * r.height;
          const wid = wEl.getAttribute("data-id") || "";
          if (wid && seenIds[`w:${wid}`]) continue;
          if (wid) seenIds[`w:${wid}`] = true;
          const src = ((photo.src || "").split("/").pop() || "").split("?")[0];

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
            raw.push({
              el: photo,
              tier: isBuried ? 4 : 1,
              sortVal: -area,
              kind: "widget",
              mode: "hero-widget",
              id: wid,
              src,
              docTop,
            });
          } else if (!isFaintOrNonInteractive) {
            raw.push({
              el: photo,
              tier: 3,
              sortVal: -area,
              kind: "widget",
              mode: "page-widget",
              id: wid,
              src,
              docTop,
            });
          }
        }

        const secs = pageRoot.querySelectorAll("[data-element_type='section'][data-id], [data-element_type='container'][data-id]");
        for (let i = 0; i < secs.length; i++) {
          const h = secs[i] as HTMLElement;
          if (h.closest("header, footer, .elementor-location-header, .elementor-location-footer, [data-elementor-type='header'], [data-elementor-type='footer']")) continue;
          let blockedSec = false;
          let cur: HTMLElement | null = h;
          while (cur && cur !== document.body && cur !== document.documentElement) {
            const cls = ((cur.className || "") as unknown as string).toString();
            if (/\belementor-hidden-desktop\b|\belementor-hidden-widescreen\b|\belementor-hidden-laptop\b/.test(cls)) {
              blockedSec = true;
              break;
            }
            const cs = window.getComputedStyle(cur);
            const op = parseFloat(cs.opacity || "1");
            if (cs.display === "none" || cs.visibility === "hidden" || (!Number.isNaN(op) && op < 0.45) || cs.pointerEvents === "none") {
              blockedSec = true;
              break;
            }
            if (cur !== activeEditArea && cur.hasAttribute("data-elementor-id") && !cur.classList.contains("elementor-edit-area-active")) {
              const dt = (cur.getAttribute("data-elementor-type") || "").toLowerCase();
              if ((dt && dt !== "wp-page" && dt !== "page") || (activeEditArea && activeEditArea.contains(cur))) {
                blockedSec = true;
                break;
              }
            }
            cur = cur.parentElement;
          }
          if (blockedSec) continue;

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
          const docTop = Math.round(r.top + window.scrollY);
          const bgId = h.getAttribute("data-id") || "";
          if (bgId && seenIds[`b:${bgId}`]) continue;
          if (bgId) seenIds[`b:${bgId}`] = true;
          const m = bi.match(/url\(["']?([^"')]+)["']?\)/);
          const bgSrc = m ? ((m[1].split("/").pop() || "").split("?")[0]) : "";
          raw.push({
            el: h,
            tier: docTop < 680 ? 2 : 5,
            sortVal: docTop,
            kind: "background",
            mode: "hero-background",
            id: bgId,
            src: bgSrc,
            docTop,
          });
        }

        raw.sort((a, b) => (a.tier !== b.tier ? a.tier - b.tier : a.sortVal - b.sortVal));
        const top = raw.slice(0, 6);
        const out: { idx: number; kind: "widget" | "background"; mode: "hero-widget" | "hero-background" | "page-widget"; id: string; src: string; docTop: number }[] = [];
        for (let k = 0; k < top.length; k++) {
          (top[k].el as HTMLElement).setAttribute("data-el4-cand", String(k));
          out.push({ idx: k, kind: top[k].kind, mode: top[k].mode, id: top[k].id, src: top[k].src, docTop: top[k].docTop });
        }
        return out;
      }).catch(() => [] as El4Cand[]);

      process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] found ${candidates.length} clickable image candidate(s)\n`);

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

      const closeStructPopup = async (): Promise<void> => {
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
      };

      let verifiedHero: El4Cand | null = null;
      for (let c = 0; c < candidates.length; c++) {
        const hero = candidates[c];
        const activated = await frame.evaluate(({ idx, isBg }) => {
          const old = document.querySelectorAll("[data-el4hero='1']");
          for (let i = 0; i < old.length; i++) old[i].removeAttribute("data-el4hero");
          const el = document.querySelector(`[data-el4-cand="${idx}"]`) as HTMLElement | null;
          if (!el) return false;
          el.scrollIntoView({ behavior: "instant", block: isBg ? "start" : "center", inline: "nearest" });
          try { (el.dataset as Record<string, string>).el4hero = "1"; } catch { /* ignore */ }
          (document as unknown as { __el4hero?: Element }).__el4hero = el;
          return true;
        }, { idx: hero.idx, isBg: hero.mode === "hero-background" }).catch(() => false);
        if (!activated) continue;

        el4HeroModeByPage.set(page, hero.mode);
        diag.heroKind = hero.kind;
        diag.isHeroZone = hero.mode !== "page-widget";
        diag.heroDocTop = hero.docTop;
        process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] trying cand #${c} kind=${hero.kind} mode=${hero.mode} docTop=${hero.docTop} id=${hero.id} src=${hero.src}\n`);
        await page.waitForTimeout(500).catch(() => undefined);

        let rect: { left: number; top: number; width: number; height: number; vw: number; vh: number } | null = null;
        for (let t = 0; t < 5; t++) {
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
            await page.waitForTimeout(350).catch(() => undefined);
            continue;
          }
          if (rect && rect.left === cur.left && rect.top === cur.top && rect.width === cur.width && rect.height === cur.height) { rect = cur; break; }
          rect = cur;
          await page.waitForTimeout(350).catch(() => undefined);
        }
        const off = await page.evaluate(() => {
          const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
          if (!f) return null;
          const r = f.getBoundingClientRect();
          return { left: r.left, top: r.top };
        }).catch(() => null);

        if (!off || !rect) continue;

        if (hero.kind === "widget") {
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
                  } catch { /* ignore */ }
                }
                return "none";
              }, hero.id)
              .catch(() => "none");
            if (apiSelected === "e-api") {
              await page.waitForTimeout(500).catch(() => undefined);
              s = await readSel();
              process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] cand #${c} selected via $e API panel="${s.panel}"\n`);
            }
          }
          if (!/image/i.test(s.panel) && c === candidates.length - 1) {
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
          await closeStructPopup();
          diag.selectedPanelTitle = s.panel;
          const chooseReady = await page.locator(EL4_MEDIA_CONTROL_SEL).first().isVisible({ timeout: 500 }).catch(() => false);
          process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] cand #${c} widget select panel="${s.panel}" chooseReady=${chooseReady}\n`);
          if (chooseReady || /image/i.test(s.panel)) {
            verifiedHero = hero;
            break;
          }
          process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] cand #${c} NOT clickable/editable, trying next section\n`);
        } else {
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
            process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] cand #${c} section handle=${handleClicked} selected=${s.type}/${s.widget} panel="${s.panel}"\n`);
            if (s.type === "section" || s.type === "container" || /edit (section|container)/i.test(s.panel)) {
              selectedSection = true;
            }
          }
          if (!selectedSection && hero.id) {
            const apiOk = await page.evaluate((targetId: string) => {
              const w = window as unknown as {
                elementor?: { getContainer?: (id: string) => unknown };
                $e?: { run?: (cmd: string, args: { container: unknown }) => void };
              };
              const container = w.elementor?.getContainer?.(targetId);
              if (container && w.$e?.run) {
                try { w.$e.run("document/elements/select", { container }); return true; } catch { /* ignore */ }
              }
              return false;
            }, hero.id).catch(() => false);
            if (apiOk) {
              await page.waitForTimeout(450).catch(() => undefined);
              const s = await readSel();
              if (s.type === "section" || s.type === "container" || /edit (section|container)/i.test(s.panel)) {
                selectedSection = true;
              }
            }
          }
          if (!selectedSection) {
            const target = await frame.evaluate(() => {
              const doc = document as unknown as { __el4hero?: Element };
              const heroEl = (doc.__el4hero || document.querySelector("[data-el4hero='1']")) as HTMLElement | null;
              if (!heroEl) return null;
              const r = heroEl.getBoundingClientRect();
              const rows = [0.85, 0.7, 0.5, 0.3, 0.15];
              const cols = [0.5, 0.35, 0.65, 0.2, 0.8];
              const points: { x: number; y: number }[] = [];
              for (const ry of rows) {
                for (const cx of cols) {
                  const x = r.left + r.width * cx;
                  const y = r.top + r.height * ry;
                  const top = document.elementFromPoint(x, y) as HTMLElement | null;
                  if (!top) continue;
                  if (top.closest("h1,h2,h3,h4,h5,h6,p,a,button")) continue;
                  const host = top.closest("[data-element_type]") as HTMLElement | null;
                  if (!host || host !== heroEl) continue;
                  points.push({ x, y });
                  if (points.length >= 4) break;
                }
                if (points.length >= 4) break;
              }
              return { points };
            }).catch(() => null);
            if (target && target.points.length > 0) {
              for (let i = 0; i < Math.min(target.points.length, 3); i++) {
                const p = target.points[i];
                await page.mouse.click(off.left + p.x, off.top + p.y).catch(() => undefined);
                await page.waitForTimeout(500).catch(() => undefined);
                const s = await readSel();
                if (s.type === "section" || s.type === "container" || /edit (section|container)/i.test(s.panel)) {
                  selectedSection = true;
                  break;
                }
              }
            }
          }
          await closeStructPopup();
          if (!selectedSection) {
            process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] cand #${c} background section NOT clickable, trying next section\n`);
            continue;
          }
          const styleTab = page.locator('.elementor-panel-navigation-tab[data-tab="style"]').first();
          if (await styleTab.isVisible().catch(() => false)) {
            await styleTab.click({ timeout: 5000 }).catch(() => undefined);
            await page.waitForTimeout(700).catch(() => undefined);
          } else {
            await page.evaluate(() => {
              const panel = document.querySelector("#elementor-panel");
              if (!panel) return;
              const all = panel.querySelectorAll("div,button,a,span");
              for (let i = 0; i < all.length; i++) {
                const el = all[i] as HTMLElement;
                if (el.children.length !== 0) continue;
                if (((el as HTMLElement).innerText || "").trim() !== "Style") continue;
                const r = el.getBoundingClientRect();
                if (r.width > 4 && r.height > 4) { el.click(); return; }
              }
            }).catch(() => undefined);
            await page.waitForTimeout(700).catch(() => undefined);
          }
          let chooseNow = await page.locator(EL4_MEDIA_CONTROL_SEL).first().isVisible().catch(() => false);
          if (!chooseNow) {
            await page.evaluate(() => {
              const panel = document.querySelector("#elementor-panel");
              if (!panel) return;
              const bgHdr = panel.querySelector(".elementor-control-section_background .elementor-panel-heading") as HTMLElement | null;
              if (bgHdr) { bgHdr.click(); return; }
              const all = panel.querySelectorAll("div,span");
              for (let i = 0; i < all.length; i++) {
                const el = all[i] as HTMLElement;
                if (el.children.length !== 0) continue;
                if (((el as HTMLElement).innerText || "").trim() !== "Background") continue;
                const r = el.getBoundingClientRect();
                if (r.width > 4 && r.height > 4) { el.click(); return; }
              }
            }).catch(() => undefined);
            await page.waitForTimeout(500).catch(() => undefined);
            chooseNow = await page.locator(EL4_MEDIA_CONTROL_SEL).first().isVisible().catch(() => false);
            if (!chooseNow) {
              const ovHdr = page.locator(".elementor-control-section_background_overlay .elementor-panel-heading").first();
              if (await ovHdr.isVisible({ timeout: 500 }).catch(() => false)) {
                await ovHdr.click({ timeout: 2000 }).catch(() => undefined);
                await page.waitForTimeout(400).catch(() => undefined);
                chooseNow = await page.locator(EL4_MEDIA_CONTROL_SEL).first().isVisible().catch(() => false);
              }
            }
          }
          if (chooseNow) {
            verifiedHero = hero;
            break;
          }
          process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] cand #${c} background section had no Choose Image control, trying next section\n`);
        }
      }

      if (verifiedHero) {
        el4SelectionVerifiedByPage.set(page, true);
      } else {
        // ERR-021: Do NOT leave a dead [data-el4hero='1'] marker on an unclickable section
        await frame.evaluate(() => {
          const old = document.querySelectorAll("[data-el4hero='1'], [data-el4-cand]");
          for (let i = 0; i < old.length; i++) {
            old[i].removeAttribute("data-el4hero");
            old[i].removeAttribute("data-el4-cand");
          }
          delete (document as unknown as { __el4hero?: Element }).__el4hero;
        }).catch(() => undefined);
        el4SelectionVerifiedByPage.set(page, false);
        diag.notes.push(`No clickable/editable image or background section opened Choose Image (tried ${candidates.length} candidate(s))`);
        process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] no clickable image found across ${candidates.length} candidate(s)\n`);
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
          await page.waitForTimeout(450).catch(() => undefined);
          await page
            .locator(".media-button-select:not([disabled]), .media-button-insert:not([disabled])")
            .first()
            .waitFor({ state: "visible", timeout: 2500 })
            .catch(() => undefined);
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
    // ERR-021: Never randomly annotate an unclickable image/section when prepareEl4Step verified none opened Edit Image.
    if (el4SelectionVerifiedByPage.get(page) === false) {
      process.stdout.write(`[section-3-elementor-4:annotate:${stepKey}] selection was not verified; refusing to annotate unclickable image\n`);
      return { count: 0, labels: [] };
    }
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
