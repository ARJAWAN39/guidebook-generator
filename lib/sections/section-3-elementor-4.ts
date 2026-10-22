import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";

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

export async function prepareEl4Step(page: Page, stepKey: string): Promise<void> {
  await waitForEl4Stable(page);
  await waitForEl4CanvasLoaded(page);
  try {
    const frame = await editorFrame(page);
    if (!frame) return;
    if (stepKey === "select-image" || stepKey === "open-library" || stepKey === "pick-image") {
      // Scroll the canvas top-to-bottom first: replaceable photos below the
      // fold may be lazy and have no size until they render.
      const scrollMax = await frame.evaluate(() => {
        const el = (document.scrollingElement || document.documentElement) as HTMLElement;
        return Math.max(0, el.scrollHeight - window.innerHeight);
      }).catch(() => 0);
      for (let s = 0; s <= 4; s++) {
        await frame.evaluate(({ m, step }) => {
          const el = (document.scrollingElement || document.documentElement) as HTMLElement;
          el.scrollTop = Math.round((m * step) / 4);
        }, { m: scrollMax, step: s }).catch(() => undefined);
        await page.waitForTimeout(350).catch(() => undefined);
      }
      process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] canvas scroll-through max=${scrollMax}\n`);
      // Detect hero kind first: a background banner has no <img> to click,
      // so blindly clicking the first image silently does the wrong thing.
      // Mark the hero and scroll it into view before measuring (rects taken
      // while it is off-screen photograph as "no annotation").
      const hero = await frame.evaluate(() => {
        // Prefer a real, loaded Image widget (e.g. the about photo): only
        // those open the photo controls with the Choose Image tool.
        let img: Element | null = null;
        let imgArea = 0;
        let imgId = "";
        let imgSrc = "";
        const widgets = document.querySelectorAll("[data-widget_type='image.default'], .elementor-widget-image");
        for (let i = 0; i < widgets.length; i++) {
          const photo = widgets[i].querySelector("img") as HTMLImageElement | null;
          if (!photo || !photo.complete || photo.naturalWidth < 10) continue;
          const r = photo.getBoundingClientRect();
          if (r.width < 200 || r.height < 100) continue;
          const area = r.width * r.height;
          if (area > imgArea) {
            imgArea = area; img = photo;
            imgId = (widgets[i] as HTMLElement).getAttribute("data-id") || "";
            imgSrc = ((photo.src || "").split("/").pop() || "").split("?")[0];
          }
        }
        let bg: Element | null = null;
        let bgArea = 0;
        const secs = document.querySelectorAll("section, [data-element_type='container']");
        for (let i = 0; i < secs.length; i++) {
          const h = secs[i] as HTMLElement;
          const bi = window.getComputedStyle(h).backgroundImage || "";
          if (bi === "none" || bi.indexOf("url(") === -1) continue;
          const r = h.getBoundingClientRect();
          if (r.width < 200 || r.height < 100) continue;
          const area = r.width * r.height;
          if (area > bgArea) { bgArea = area; bg = secs[i]; }
        }
        let el: Element | null = null;
        let kind = "none";
        let id = "";
        if (img) { el = img; kind = "widget"; id = imgId; }
        else if (bg) { el = bg; kind = "background"; }
        if (el) {
          (el as HTMLElement).scrollIntoView({ block: "center", inline: "nearest" });
          try { ((el as HTMLElement).dataset as Record<string, string>).el4hero = "1"; } catch { /* ignore */ }
          (document as unknown as { __el4hero?: Element }).__el4hero = el;
        }
        return { kind, id, src: imgSrc };
      }).catch(() => ({ kind: "unknown", id: "", src: "" }) as const);
      process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] hero kind=${hero.kind} id=${hero.id} src=${hero.src}\n`);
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
          // A real photo: click its center, exactly like a human would.
          await page.mouse.click(off.left + rect.left + rect.width / 2, off.top + rect.top + rect.height / 2).catch(() => undefined);
          await page.waitForTimeout(500).catch(() => undefined);
          const s = await readSel();
          process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] center click selected=${s.type}/${s.widget} panel="${s.panel}"\n`);
        } else if (off && rect) {
          // Banner: sample click points whose top element belongs to the
          // hero, not to overlay text (clicking a headline selects the
          // headline, and the photo controls never appear).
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
                const host = top.closest("section,[data-element_type]") as HTMLElement | null;
                if (!host) { noHost++; continue; }
                if (host !== heroEl && !host.contains(heroEl) && !heroEl.contains(host)) { wrongHost++; continue; }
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
            process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] no text-free click point (off=${off ? "ok" : "none"} checked=${target ? target.dbg.checked : -1})\n`);
          }
        } else {
          process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] no click: settled=${rect ? "ok" : "none"} off=${off ? "ok" : "none"}\n`);
        }
      }
      // Close the Structure/navigator popup when open: it covers the photo
      // and makes the figure look unprofessional. Runs before any modal
      // opens, so its close button cannot be confused with the modal's.
      const structClosed = await page.evaluate(() => {
        // The popup X is an icon-only button (no text): match by label,
        // title, class, or close icon, then confirm a Structure popup owns it.
        const closeish = (b: HTMLElement): boolean => {
          const aria = (((b.getAttribute("aria-label") || "").trim() || "").toLowerCase());
          const title = (((b.getAttribute("title") || "").trim() || "").toLowerCase());
          if (aria === "close" || title === "close") return true;
          const txt = ((b as HTMLElement).innerText || "").trim();
          if (txt === "×" || txt === "x" || txt === "Close") return true;
          const cls = ((((b as HTMLElement).className || "") as unknown as string).toString() || "").toLowerCase();
          if (cls.indexOf("close") !== -1) return true;
          const icon = b.querySelector("i,svg");
          if (icon) {
            const ic = ((((icon as HTMLElement).className || "") as unknown as string).toString() || "").toLowerCase();
            if (ic.indexOf("close") !== -1) return true;
          }
          return false;
        };
        const cands = document.querySelectorAll("button, [role='button']");
        for (let i = 0; i < cands.length; i++) {
          const b = cands[i] as HTMLElement;
          if (!closeish(b)) continue;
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
      if (hero.kind === "background" && (stepKey === "open-library" || stepKey === "pick-image")) {
        // Banner photos have no image control on the Content tab: the
        // Choose Image control lives under Style > Background. Tabs are
        // found by text so Elementor class renames cannot break this, and
        // the probe logs what the panel actually shows for diagnosis.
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
        const chooseNow = await page.locator(".elementor-control-media__replace, button:has-text('Choose Image')").first().isVisible().catch(() => false);
        if (!chooseNow) {
          const bgProbe = await page.evaluate(() => {
            const panel = document.querySelector("#elementor-panel");
            if (!panel) return "no-panel";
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
          const reopened = await page.locator(".elementor-control-media__replace, button:has-text('Choose Image')").first().isVisible().catch(() => false);
          process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] background heading clicked=${bgProbe} choose-image visible=${reopened}\n`);
        } else {
          process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] choose-image already visible after style tab\n`);
        }
      }
    }
    if (stepKey === "open-library" || stepKey === "pick-image") {
      // The Choose Image control is a div (elementor-control-media__replace),
      // not a button: look for the div first, fall back to a button.
      const replaceTool = page.locator(".elementor-control-media__replace").first();
      const chooseBtn = page.locator("button:has-text('Choose Image')").first();
      const divVisible = await replaceTool.isVisible().catch(() => false);
      const btnVisible = await chooseBtn.isVisible().catch(() => false);
      const chooseVisible = divVisible || btnVisible;
      process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] choose-image visible=${chooseVisible} via=${divVisible ? "replace-div" : "button"}\n`);
      if (chooseVisible) {
        if (divVisible) await replaceTool.click({ timeout: 5000 }).catch(() => undefined);
        else await chooseBtn.click({ timeout: 5000 }).catch(() => undefined);
        await page.waitForTimeout(800).catch(() => undefined);
        // Show the library shelves, never the upload view: existing photos
        // live under Media Library.
        const libTab = page.locator(".media-menu-item:has-text('Media Library')").first();
        const libVisible = await libTab.isVisible().catch(() => false);
        if (libVisible) {
          await libTab.click({ timeout: 5000 }).catch(() => undefined);
          await page.waitForTimeout(800).catch(() => undefined);
        }
        process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] media library tab visible=${libVisible}\n`);
      }
      const modal = await page.locator(".attachments-wrapper li.attachment").count().catch(() => 0);
      process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] media thumbnails visible=${modal}\n`);
      if (stepKey === "pick-image" && modal > 0) {
        // Click a thumbnail whose photo has actually loaded (skip blank
        // placeholders), and log which file was picked.
        const picked = await page.evaluate(() => {
          const thumbs = document.querySelectorAll(".attachments-wrapper li.attachment");
          const nameOf = (li: Element): string =>
            ((li.getAttribute("data-id") || li.textContent || "").trim().slice(0, 60));
          for (let i = 0; i < thumbs.length; i++) {
            const img = thumbs[i].querySelector("img") as HTMLImageElement | null;
            if (img && img.complete && img.naturalWidth > 10) return { index: i, name: nameOf(thumbs[i]) };
          }
          return thumbs.length > 0 ? { index: 0, name: nameOf(thumbs[0]) } : null;
        }).catch(() => null);
        if (picked) {
          await page.locator(".attachments-wrapper li.attachment").nth(picked.index).click({ timeout: 5000 }).catch(() => undefined);
          await page.waitForTimeout(400).catch(() => undefined);
          process.stdout.write(`[section-3-elementor-4:prepare:${stepKey}] picked thumbnail #${picked.index} "${picked.name}"\n`);
        }
      }
    }
  } catch {
    // Non-fatal.
  }
}

/** Discard the unsaved swap by reloading the editor. */
export async function restoreEl4Step(page: Page, stepKey: string): Promise<void> {
  try {
    if (stepKey === "pick-image") {
      await page.keyboard.press("Escape").catch(() => undefined);
      await page.reload({ waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => undefined);
      await waitForEl4Stable(page);
    } else if (stepKey === "open-library") {
      await page.keyboard.press("Escape").catch(() => undefined);
      await page.waitForTimeout(300);
    }
  } catch {
    // Non-fatal.
  }
}

export interface El4AnnotationResult {
  count: number;
  labels: string[];
}

export async function annotateEl4Step(page: Page, stepKey: string): Promise<El4AnnotationResult> {
  await waitForEl4CanvasLoaded(page);
  const labels: Record<string, string> = {
    "select-image": "Hero Image",
    "open-library": "Media Library",
    "pick-image": "Select Button",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-3-elementor-4: unknown step "${stepKey}"`);
  let box: { left: number; top: number; width: number; height: number } | null = null;
  if (stepKey === "select-image") {
    // Box what was actually selected: largest photo widget, or the hero
    // section when the banner is a background image (gx homepage).
    const frame = await editorFrame(page);
    if (frame) {
      // Bring the hero back into view first: the canvas may have moved
      // since prepare ran, and a box measured off-screen is useless.
      // Prefer the Image widget; background banners are only a fallback.
      await frame.evaluate(() => {
        let best: HTMLElement | null = null;
        let bestArea = 0;
        const consider = (el: HTMLElement) => {
          const b = el.getBoundingClientRect();
          if (b.width < 200 || b.height < 100) return;
          const area = b.width * b.height;
          if (area > bestArea) { bestArea = area; best = el; }
        };
        const widgets = document.querySelectorAll("[data-widget_type='image.default'], .elementor-widget-image");
        for (let i = 0; i < widgets.length; i++) {
          const photo = widgets[i].querySelector("img") as HTMLImageElement | null;
          if (!photo || !photo.complete || photo.naturalWidth < 10) continue;
          consider(photo);
        }
        if (!best) {
          const secs = document.querySelectorAll("section, [data-element_type='container']");
          for (let i = 0; i < secs.length; i++) {
            const h = secs[i] as HTMLElement;
            const bi = window.getComputedStyle(h).backgroundImage || "";
            if (bi === "none" || bi.indexOf("url(") === -1) continue;
            consider(h);
          }
        }
        if (best) (best as HTMLElement).scrollIntoView({ block: "center", inline: "nearest" });
      }).catch(() => undefined);
      await page.waitForTimeout(500).catch(() => undefined);
      const r = await frame.evaluate(() => {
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
        let bg: { left: number; top: number; width: number; height: number; area: number } | null = null;
        const secs = document.querySelectorAll("section, [data-element_type='container']");
        for (let i = 0; i < secs.length; i++) {
          const h = secs[i] as HTMLElement;
          const bi = window.getComputedStyle(h).backgroundImage || "";
          if (bi === "none" || bi.indexOf("url(") === -1) continue;
          const b = h.getBoundingClientRect();
          if (b.width < 200 || b.height < 100) continue;
          const area = b.width * b.height;
          if (!bg || area > bg.area) bg = { left: b.left, top: b.top, width: b.width, height: b.height, area };
        }
        return bg;
      }).catch(() => null) as { left: number; top: number; width: number; height: number } | null;
      if (r) {
        const off = await page.evaluate(() => {
          const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
          if (!f) return null;
          const b = f.getBoundingClientRect();
          return { left: b.left, top: b.top };
        }).catch(() => null);
        if (off) box = { left: r.left + off.left, top: r.top + off.top, width: r.width, height: r.height };
      }
    }
  } else if (stepKey === "open-library") {
    // Box the open library window itself when it is up; otherwise box the
    // button that opens it. Boxing a button hidden behind the modal would
    // point at something the reader cannot see.
    const found = await page.evaluate(() => {
      const visible = (h: Element) => {
        const el = h as HTMLElement;
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden") return null;
        const r = el.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) return null;
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      };
      const modal = document.querySelector(".media-modal-content, .media-modal");
      const m = modal ? visible(modal) : null;
      if (m) return m;
      // The Choose Image control is a div, not a button (exact text match
      // so panel groups with longer labels are not boxed by mistake).
      const divs = document.querySelectorAll("div");
      for (let i = 0; i < divs.length; i++) {
        if (((divs[i] as HTMLElement).innerText || "").trim() !== "Choose Image") continue;
        const r = visible(divs[i]);
        if (r) return r;
      }
      const btns = document.querySelectorAll("button");
      for (let i = 0; i < btns.length; i++) {
        if (((btns[i] as HTMLElement).innerText || "").indexOf("Choose Image") === -1) continue;
        const r = visible(btns[i]);
        if (r) return r;
      }
      return null;
    }).catch(() => null);
    box = found as { left: number; top: number; width: number; height: number } | null;
  } else {
    // Box the modal's Select button (the action that inserts the chosen
    // photo into the editor), then the chosen thumbnail as fallback.
    const found = await page.evaluate(() => {
      const visible = (h: Element) => {
        const el = h as HTMLElement;
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden") return null;
        const r = el.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) return null;
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      };
      const selectBtn = document.querySelector(".media-button-select");
      const s = selectBtn ? visible(selectBtn) : null;
      if (s) return s;
      const btns = document.querySelectorAll(".media-modal button");
      for (let i = 0; i < btns.length; i++) {
        if (((btns[i] as HTMLElement).innerText || "").trim() !== "Select") continue;
        const r = visible(btns[i]);
        if (r) return r;
      }
      const chosen = document.querySelector(".attachments-wrapper li.attachment.selected");
      if (chosen) {
        const r = visible(chosen);
        if (r) return r;
      }
      const thumbs = document.querySelectorAll(".attachments-wrapper li.attachment");
      if (thumbs.length > 0) {
        const r = visible(thumbs[0]);
        if (r) return r;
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
        // Giant box (e.g. a full banner): no side has room, so pin a
        // down-pointer overlapping the top edge instead of drawing nothing.
        const ax = Math.max(4, Math.min(cx - 14, vw - 32));
        const ay = Math.max(4, Math.min(Math.round(b.top) + 6, vh - 104));
        arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:28px;height:100px;">'
          + '<line x1="14" y1="2" x2="14" y2="78" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
          + '<line x1="14" y1="2" x2="14" y2="78" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
          + '<path d="M14,96 L5,78 L23,78 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
      }
      if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
    }
  }, { b: full });
    if (draw === 0 && stepKey === "select-image") {
      // Layout may still shift after the box is drawn: if the photo moved,
      // wipe the stale box and draw once more at the new spot.
      await page.waitForTimeout(800).catch(() => undefined);
      const reframe = await editorFrame(page);
      const re = reframe ? await reframe.evaluate(() => {
        let best: { left: number; top: number; width: number; height: number } | null = null;
        let bestArea = 0;
        const widgets = document.querySelectorAll("[data-widget_type='image.default'], .elementor-widget-image");
        for (let i = 0; i < widgets.length; i++) {
          const photo = widgets[i].querySelector("img") as HTMLImageElement | null;
          if (!photo || !photo.complete || photo.naturalWidth < 10) continue;
          const b = photo.getBoundingClientRect();
          if (b.width < 200 || b.height < 100) continue;
          const area = b.width * b.height;
          if (area > bestArea) { bestArea = area; best = { left: b.left, top: b.top, width: b.width, height: b.height }; }
        }
        return best;
      }).catch(() => null) : null;
      const reoff = await page.evaluate(() => {
        const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
        if (!f) return null;
        const b = f.getBoundingClientRect();
        return { left: b.left, top: b.top };
      }).catch(() => null);
      if (re && reoff) {
        const drift = Math.hypot((re.left + reoff.left) - full.left, (re.top + reoff.top) - full.top);
        if (drift > 60) {
          process.stdout.write(`[section-3-elementor-4:annotate:${stepKey}] box drifted ${Math.round(drift)}px, redrawing\n`);
          full = { left: re.left + reoff.left, top: re.top + reoff.top, width: re.width, height: re.height, right: re.left + reoff.left + re.width, bottom: re.top + reoff.top + re.height };
          await page.evaluate(() => {
            const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
            for (let i = 0; i < existing.length; i++) existing[i].remove();
          }).catch(() => undefined);
          continue;
        }
      }
    }
    break;
  }
  return { count: 1, labels: [label] };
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
