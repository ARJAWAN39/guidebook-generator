import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";
import { closeFloatingStructurePanel, dismissBlockingModals, ensureEditorBootedFast, resetEditorWorkspace, stabilizeCanvasAnimations } from "./editor-recovery";
import { resolveContextualDemoValues } from "../ai/contextual-edits";
import { aiSelectPanelInputControl } from "../ai/vision-annotator";

/**
 * Section 3 Elementor 5 — Update buttons and links
 * (section-3-elementor-5.ts). Select the CTA button, rewrite its label,
 * repoint its URL. No save is ever clicked; restore reloads to discard.
 */

export const EL5_SECTION_TITLE = "10. Update Buttons and Links";

/** A missing panel control must fail the step, not silently ship a bad figure. */
class El5FigureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "El5FigureError";
  }
}

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

export function isEl5Step(step: PlanStep): boolean {
  if (step.id.startsWith("el5-")) return true;
  const h = identityHaystack(step);
  if (/wp-login|visit site|view site|live public website|edit\.php|upload\.php|nav-menus|editor overview|el1-|el2-|el3-|el4-|el6-|el7-|el8-|el9-|el10-|el11-/i.test(h)) return false;
  return /button.*(label|text|url|link)|cta|call to action/i.test(`${step.title} ${step.sectionTitle}`);
}

function el5Step(id: string, stepNumber: number, title: string, instruction: string, action: PlanStep["action"],
  highlightSelectors: string[], labels: string[], calloutNote: string): PlanStep {
  return {
    id: `el5-${id}`, stepNumber, sectionTitle: EL5_SECTION_TITLE, title, instruction,
    urlPath: "post.php?post=24&action=elementor", action,
    highlightSelectors, labels,
    figureCaption: `Figure ${stepNumber} — ${title}`, calloutNote,
  };
}

export const buildEl5Steps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps = [
    el5Step("select-button", i++, "Select the CTA Button", "Click the standout call-to-action button [CTA Button] on the canvas to select it.",
      "click", ["#elementor-preview-iframe"], ["CTA Button"], "Its settings open in the side panel."),
    el5Step("edit-button-text", i++, "Rewrite the Button Label", "Change the button text [Button Text] in the Content tab to the new wording.",
      "click", ["#elementor-preview-iframe"], ["Button Text"], "Short labels convert best: 2–4 words."),
    el5Step("set-button-url", i++, "Repoint the Button Link", "Type the destination address in the Link field [Button Link] so clicks land correctly.",
      "click", ["#elementor-preview-iframe"], ["Button Link"], "Use full https addresses, never bare domains."),
  ];
  return { steps, nextIndex: i };
};

async function editorFrame(page: Page) {
  const el = await page.$("#elementor-preview-iframe");
  if (!el) return null;
  return el.contentFrame().catch(() => null);
}

export async function waitForEl5Stable(page: Page): Promise<void> {
  await ensureEditorBootedFast(page, 15000);
  await page.waitForTimeout(250);
}

/** Wait until the Elementor side panel is ready: it loads separately from
 *  the canvas, and clicking/filling before it appears silently does nothing. */
export async function waitForEl5Panel(page: Page, stepKey: string): Promise<boolean> {
  for (let t = 0; t < 30; t++) {
    const ready = await page.evaluate(() => {
      const panel = document.querySelector("#elementor-panel") as HTMLElement | null;
      if (!panel) return false;
      if (panel.getBoundingClientRect().width < 10) return false;
      const title = document.querySelector("#elementor-panel-header-title") as HTMLElement | null;
      if (title && ((title.innerText || "").trim() || title.querySelector("svg, img"))) return true;
      return Boolean(
        document.querySelector("#elementor-panel-elements-search-input, .elementor-element-wrapper, #elementor-controls"),
      );
    }).catch(() => false);
    if (ready) {
      process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] panel ready=true\n`);
      return true;
    }
    await page.waitForTimeout(1000).catch(() => undefined);
  }
  process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] panel ready=false\n`);
  return false;
}

/** Locked CTA across steps of one run: 10.1 finds it once, 10.2/10.3 go
 *  straight back to it by widget id instead of re-hunting and re-scrolling.
 *  The worker runs one scan at a time, so module state is safe; a label
 *  mismatch or missing element drops the lock and hunts fresh. */
let lockedButton: { id: string; label: string } | null = null;
const el5SelectionVerifiedByPage = new WeakMap<object, boolean>();
const el5OriginalInputsByPage = new WeakMap<
  object,
  { text?: string; textSelector?: string; url?: string; urlSelector?: string }
>();

const EL5_TEXT_CONTROL_SEL =
  "input[data-setting='text'], input[data-setting='button_text'], input[data-setting='btn_text'], input[data-setting$='_button_text']";
const EL5_URL_CONTROL_SEL =
  "input[data-setting='url'], input[placeholder*='URL' i], input[placeholder*='http' i], input[type='url']";
const EL5_ANY_CONTROL_SEL = `${EL5_TEXT_CONTROL_SEL}, ${EL5_URL_CONTROL_SEL}`;

/** Select the CTA button, edit its label, set its URL (all unsaved, reverted in-place). */
export async function prepareEl5Step(page: Page, stepKey: string): Promise<void> {
  if (stepKey === "select-button") {
    lockedButton = null;
    el5SelectionVerifiedByPage.set(page, false);
  }
  await waitForEl5Stable(page);
  await closeFloatingStructurePanel(page, `el5:${stepKey}`);
  await dismissBlockingModals(page, `el5:${stepKey}`);
  await stabilizeCanvasAnimations(page);
  if (!(await waitForEl5Panel(page, stepKey))) return;
  try {
    const frame = await editorFrame(page);
    if (!frame) return;
    if (await page.locator("#elementor-panel-page-menu").isVisible({ timeout: 400 }).catch(() => false)) {
      await page.locator("#elementor-panel-header-add-button").click({ timeout: 1500 }).catch(() => undefined);
      await page.waitForTimeout(250);
    }

    // Fast path for 6.2 / 6.3: if 6.1 already selected the locked button and the
    // Content control is already visible in #elementor-panel, avoid re-clicking the canvas.
    const wantControlSel = stepKey === "edit-button-text" ? EL5_TEXT_CONTROL_SEL : EL5_URL_CONTROL_SEL;
    const panelAlreadyReady =
      stepKey !== "select-button" &&
      lockedButton !== null &&
      (await page.locator(wantControlSel).first().isVisible().catch(() => false));

    if (!panelAlreadyReady && (stepKey === "select-button" || stepKey === "edit-button-text" || stepKey === "set-button-url")) {
      type El5Cand = { idx: number; via: string; label: string; doc: "frame" | "page"; wid: string; score: number };
      let candidates: El5Cand[] = [];
      let headerSkipped: string[] = [];
      let diag = "";

      // Locked pick first: 10.2/10.3 go straight back to 10.1's verified button by
      // widget id — no search, no scroll. A missing element drops the lock.
      if (stepKey !== "select-button" && lockedButton) {
        const relock = await frame.evaluate((wanted) => {
          const old = document.querySelectorAll("[data-el5-cand], [data-el5btn='1']");
          for (let i = 0; i < old.length; i++) {
            old[i].removeAttribute("data-el5-cand");
            old[i].removeAttribute("data-el5btn");
          }
          const host = document.querySelector(`[data-id="${wanted}"]`) as HTMLElement | null;
          if (!host) return null;
          const btn = (host.matches("a.elementor-button, .elementor-button, a.wp-element-button, .wp-block-button__link") ? host : host.querySelector("a.elementor-button, .elementor-button, a.wp-element-button, .wp-block-button__link")) as HTMLElement | null;
          const target = btn || host;
          const r = target.getBoundingClientRect();
          if (r.width < 40 || r.height < 10) return null;
          target.setAttribute("data-el5-cand", "0");
          return { label: ((target.innerText || "").replace(/\s+/g, " ").trim().slice(0, 40)) };
        }, lockedButton.id).catch(() => null);
        if (relock && (!lockedButton.label || !relock.label || relock.label === lockedButton.label)) {
          candidates = [{ idx: 0, via: "locked-id", label: relock.label || lockedButton.label, doc: "frame", wid: lockedButton.id, score: 999 }];
          process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] locked id=${lockedButton.id} reused label="${candidates[0].label}"\n`);
        } else {
          process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] locked id=${lockedButton.id} stale, hunting\n`);
          lockedButton = null;
        }
      }

      const huntFrame = async (): Promise<boolean> => {
        const res = await frame.evaluate(() => {
          try {
            const old = document.querySelectorAll("[data-el5-cand], [data-el5btn='1']");
            for (let i = 0; i < old.length; i++) {
              old[i].removeAttribute("data-el5-cand");
              old[i].removeAttribute("data-el5btn");
            }
            const CTA_WORDS = ["view", "product", "quote", "contact", "shop", "buy", "get", "learn", "more", "read", "sign", "start", "book", "call", "demo", "trial", "order", "price", "service", "book", "consult", "start", "speak", "whatsapp"];
            // Prefer the active editable page root so nested non-editable templates are ignored.
            const activeEditArea = document.querySelector(".elementor-edit-area-active") as HTMLElement | null;
            const pageRoot = (activeEditArea ||
              document.querySelector('.elementor-edit-area, [data-elementor-type="wp-page"], [data-elementor-type="page"], .elementor-section-wrap') ||
              document.body) as HTMLElement;
            const els = pageRoot.querySelectorAll(
              "a.elementor-button-link, a.elementor-button, .elementor-button a, .elementor-button, button.elementor-button, a.wp-element-button, .wp-block-button__link, [data-e-type*='button'] a, [data-e-type*='button'], a[class*='btn'], a[class*='button']",
            );
            const table: { text: string; href: string; score: number; wid: string }[] = [];
            const skipped: string[] = [];
            const ranked: { el: HTMLElement; score: number; label: string; wid: string; via: string }[] = [];
            const seenWids: Record<string, boolean> = {};
            let total = 0;
            let sized = 0;
            let withText = 0;
            let skippedHidden = 0;
            for (let i = 0; i < els.length; i++) {
              const h = els[i] as HTMLElement;
              const r = h.getBoundingClientRect();
              total++;
              if (r.width < 40 || r.height < 10) continue;
              sized++;

              // ERR-021: Skip greyed-out / responsive-hidden-on-desktop / dimmed / non-clickable sections
              // and non-editable nested templates so we move on to a real clickable section instead.
              let unclickableReason = "";
              let cur: HTMLElement | null = h;
              while (cur && cur !== document.body && cur !== document.documentElement) {
                const cls = ((cur.className || "") as unknown as string).toString();
                if (/\belementor-hidden-desktop\b|\belementor-hidden-widescreen\b|\belementor-hidden-laptop\b/.test(cls)) {
                  unclickableReason = "hidden-desktop";
                  break;
                }
                const cs = window.getComputedStyle(cur);
                if (cs.display === "none" || cs.visibility === "hidden") {
                  unclickableReason = "hidden-css";
                  break;
                }
                const op = parseFloat(cs.opacity || "1");
                if (!Number.isNaN(op) && op < 0.45) {
                  unclickableReason = "dimmed-opacity";
                  break;
                }
                if (cs.pointerEvents === "none") {
                  unclickableReason = "pointer-events-none";
                  break;
                }
                // Nested Elementor document (saved template / loop / popup) without active edit area
                if (cur !== activeEditArea && cur.hasAttribute("data-elementor-id") && !cur.classList.contains("elementor-edit-area-active")) {
                  const docType = (cur.getAttribute("data-elementor-type") || "").toLowerCase();
                  if (docType && docType !== "wp-page" && docType !== "page") {
                    unclickableReason = `nested-${docType}`;
                    break;
                  }
                  if (activeEditArea && activeEditArea.contains(cur)) {
                    unclickableReason = "nested-template";
                    break;
                  }
                }
                cur = cur.parentElement;
              }
              if (unclickableReason) {
                skippedHidden++;
                continue;
              }

              const _t = h.querySelector(".elementor-button-text") as HTMLElement | null;
              const _raw = _t && _t.textContent ? _t.textContent : (h.innerText || "");
              const text = (_raw.replace(/\s+/g, " ").trim()).slice(0, 40);
              if (text) withText++;

              const _hdr = h.closest('header,[data-elementor-type="header"],[data-elementor-type="footer"],.elementor-location-header,.elementor-location-footer') as HTMLElement | null;
              const chrome = _hdr ? (((_hdr.getAttribute && _hdr.getAttribute("data-elementor-type")) || _hdr.tagName || "header").toLowerCase()) : "";
              if (chrome) {
                if (skipped.length < 6) skipped.push(`${text} (${chrome})`);
                continue;
              }

              const widgetHost = h.closest("[data-element_type='widget'][data-id]") as HTMLElement | null;
              const anyHost = (widgetHost || h.closest("[data-id]")) as HTMLElement | null;
              const wid = anyHost ? (anyHost.getAttribute("data-id") || "") : "";
              const wtype = widgetHost ? (widgetHost.getAttribute("data-widget_type") || "").toLowerCase() : "";
              if (wid && seenWids[wid]) continue;
              if (wid) seenWids[wid] = true;

              const href = (h as HTMLAnchorElement).href || h.getAttribute("href") || "";
              const words = text ? text.split(" ").length : 0;
              let score = 0;
              if (wtype.indexOf("button") !== -1) score += 4;
              else if (widgetHost) score += 2;
              if (h.matches("a.elementor-button-link")) score += 2;
              if (href && href.indexOf("#") !== 0) score += 2;
              if (words >= 1 && words <= 4) score += 1;
              const low = text.toLowerCase();
              for (let w = 0; w < CTA_WORDS.length; w++) {
                if (low.indexOf(CTA_WORDS[w]) !== -1) { score += 2; break; }
              }
              score += Math.min(2, Math.round((r.width * r.height) / 50000));
              table.push({ text, href: href.slice(0, 60), score, wid });
              ranked.push({ el: h, score, label: text, wid, via: `cta-link-${score}` });
            }
            ranked.sort((a, b) => b.score - a.score);
            const top = ranked.slice(0, 8);
            const out: { idx: number; via: string; label: string; doc: "frame"; wid: string; score: number }[] = [];
            for (let k = 0; k < top.length; k++) {
              top[k].el.setAttribute("data-el5-cand", String(k));
              out.push({ idx: k, via: top[k].via, label: top[k].label, doc: "frame", wid: top[k].wid, score: top[k].score });
            }
            try {
              (window as unknown as { __el5table?: unknown }).__el5table = table.slice(0, 8);
            } catch { /* ignore */ }
            if (out.length > 0) {
              return { candidates: out, counts: `total=${total} sized=${sized} text=${withText} hiddenSkipped=${skippedHidden}` };
            }
            if (skipped.length > 0) return { skipped };
            return { counts: `total=${total} sized=${sized} text=${withText} hiddenSkipped=${skippedHidden}` };
          } catch (e) {
            return { evalError: e instanceof Error ? e.message : String(e) };
          }
        }).catch(() => null);
        if (res && "evalError" in res) {
          diag = `eval-error: ${(res as { evalError: string }).evalError}`.slice(0, 200);
          process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] hunt failed: ${diag}\n`);
          return false;
        }
        if (res && "skipped" in res && Array.isArray(res.skipped)) {
          headerSkipped = res.skipped;
          return true;
        }
        if (res && "candidates" in res && Array.isArray(res.candidates)) {
          candidates = res.candidates;
          diag = "";
          return candidates.length > 0;
        }
        if (res && "counts" in res && typeof res.counts === "string") {
          diag = res.counts;
        }
        return false;
      };

      // Settle first: never hunt a blank page. The panel loads before the
      // canvas paints, so wait until content exists (or ~10s cap).
      for (let t = 0; t < 20; t++) {
        const content = await frame.evaluate(() => {
          const els = document.querySelectorAll("a.elementor-button-link, a.elementor-button, .elementor-button a, .elementor-button, a.wp-element-button, .wp-block-button__link, img, h1, h2, h3, p");
          for (let i = 0; i < els.length; i++) {
            const r = (els[i] as HTMLElement).getBoundingClientRect();
            if (r.width > 40 && r.height > 10) return true;
          }
          return false;
        }).catch(() => true);
        if (content) break;
        await page.waitForTimeout(500).catch(() => undefined);
      }

      // Visible area first: no scrolling (skipped when the lock hit).
      if (candidates.length === 0) await huntFrame();
      if (candidates.length > 0) {
        process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] visible check: found ${candidates.length} candidate(s), top="${candidates[0].label}"\n`);
      } else if (headerSkipped.length === 0) {
        process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] visible check: none (${diag || "no counts"})\n`);
      }
      if (candidates.length === 0 && headerSkipped.length === 0) {
        const sweepMax = await frame.evaluate(() => {
          const el = (document.scrollingElement || document.documentElement) as HTMLElement;
          return Math.max(0, el.scrollHeight - window.innerHeight);
        }).catch(() => 0);
        const sweepStep = 400;
        for (let y = sweepStep; y <= sweepMax && candidates.length === 0 && headerSkipped.length === 0; y += sweepStep) {
          const top = Math.min(y, sweepMax);
          await frame.evaluate((pos) => {
            const el = (document.scrollingElement || document.documentElement) as HTMLElement;
            el.scrollTop = pos;
          }, top).catch(() => undefined);
          await page.waitForTimeout(600).catch(() => undefined);
          process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] sweep y=${top}/${sweepMax}\n`);
          await huntFrame();
        }
        if (candidates.length === 0 && headerSkipped.length === 0 && sweepMax > 0) {
          await frame.evaluate(() => {
            const el = (document.scrollingElement || document.documentElement) as HTMLElement;
            el.scrollTop = 0;
          }).catch(() => undefined);
          await page.waitForTimeout(600).catch(() => undefined);
          await huntFrame();
        }
      }
      if (candidates.length === 0 && headerSkipped.length > 0) {
        process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] only header-template buttons, skipping (needs document switch): ${JSON.stringify(headerSkipped).slice(0, 200)}\n`);
      }
      if (candidates.length === 0 && headerSkipped.length === 0) {
        const pres = await page.evaluate(() => {
          const old = document.querySelectorAll("[data-el5-cand], [data-el5btn='1']");
          for (let i = 0; i < old.length; i++) {
            old[i].removeAttribute("data-el5-cand");
            old[i].removeAttribute("data-el5btn");
          }
          const CTA_WORDS = ["view", "product", "quote", "contact", "shop", "buy", "get", "learn", "more", "read", "sign", "start", "book", "call", "demo", "trial", "order", "price", "service"];
          const els = document.querySelectorAll("#elementor-preview a.elementor-button-link, #elementor-preview a.elementor-button, #elementor-preview .elementor-button, .elementor-editor-preview a.elementor-button-link, .elementor-editor-preview a.elementor-button, .elementor-editor-preview .elementor-button, #elementor-canvas a.elementor-button-link, #elementor-canvas a.elementor-button, #elementor-canvas .elementor-button");
          const ranked: { el: HTMLElement; score: number; label: string; wid: string }[] = [];
          for (let i = 0; i < els.length; i++) {
            const h = els[i] as HTMLElement;
            if (h.closest("#elementor-panel,#wpadminbar,.elementor-panel,.elementor-top-bar,#elementor-navigator,.media-modal,.dialog-widget")) continue;
            if (h.closest('header,[data-elementor-type="header"],[data-elementor-type="footer"],.elementor-location-header,.elementor-location-footer')) continue;
            let hidden = false;
            let cur: HTMLElement | null = h;
            while (cur && cur !== document.body && cur !== document.documentElement) {
              const cls = ((cur.className || "") as unknown as string).toString();
              if (/\belementor-hidden-desktop\b|\belementor-hidden-widescreen\b|\belementor-hidden-laptop\b/.test(cls)) { hidden = true; break; }
              const cs = window.getComputedStyle(cur);
              const op = parseFloat(cs.opacity || "1");
              if (cs.display === "none" || cs.visibility === "hidden" || (!Number.isNaN(op) && op < 0.45) || cs.pointerEvents === "none") { hidden = true; break; }
              cur = cur.parentElement;
            }
            if (hidden) continue;
            const r = h.getBoundingClientRect();
            if (r.width < 40 || r.height < 10) continue;
            const t = h.querySelector(".elementor-button-text") as HTMLElement | null;
            const raw = t && t.textContent ? t.textContent : (h.innerText || "");
            const text = (raw.replace(/\s+/g, " ").trim()).slice(0, 40);
            const href = (h as HTMLAnchorElement).href || h.getAttribute("href") || "";
            let score = 0;
            if (h.matches("a.elementor-button-link")) score += 2;
            if (href && href.indexOf("#") !== 0) score += 2;
            if (text) {
              const words = text.split(" ").length;
              if (words >= 1 && words <= 4) score += 1;
              const low = text.toLowerCase();
              for (let w = 0; w < CTA_WORDS.length; w++) {
                if (low.indexOf(CTA_WORDS[w]) !== -1) { score += 2; break; }
              }
            }
            score += Math.min(2, Math.round((r.width * r.height) / 50000));
            const wid = ((h.closest("[data-id]") as HTMLElement | null)?.getAttribute("data-id")) || "";
            ranked.push({ el: h, score, label: text, wid });
          }
          ranked.sort((a, b) => b.score - a.score);
          const out: { idx: number; via: string; label: string; doc: "page"; wid: string; score: number }[] = [];
          for (let k = 0; k < Math.min(ranked.length, 6); k++) {
            ranked[k].el.setAttribute("data-el5-cand", String(k));
            out.push({ idx: k, via: `page-cta-score-${ranked[k].score}`, label: ranked[k].label, doc: "page", wid: ranked[k].wid, score: ranked[k].score });
          }
          return out;
        }).catch(() => [] as El5Cand[]);
        if (pres.length > 0) {
          candidates = pres;
          process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] page fallback picked ${pres.length} candidate(s), top="${pres[0].label}"\n`);
        }
      }

      const readSel = async (): Promise<{ type: string; widget: string; panel: string }> => {
        const readEd = () => {
          const ed = document.querySelector(".elementor-element-editable");
          const host = ed ? (ed.closest("[data-element_type]") as HTMLElement | null) : null;
          return {
            type: host ? (host.getAttribute("data-element_type") || "?") : "none",
            widget: host ? (host.getAttribute("data-widget_type") || "") : "",
          };
        };
        let sel = await frame.evaluate(readEd).catch(() => ({ type: "unknown", widget: "" }));
        if (sel.type === "none" || sel.type === "unknown") {
          sel = await page.evaluate(readEd).catch(() => sel);
        }
        const panel = await page.evaluate(() => {
          const t = document.querySelector("#elementor-panel-header-title");
          return t ? ((((t as HTMLElement).innerText || "").trim().slice(0, 40) || "empty")) : "no-panel-title";
        }).catch(() => "unknown");
        return { type: sel.type, widget: sel.widget, panel };
      };

      const ensureContentTab = async (): Promise<void> => {
        const contentTab = page.locator('.elementor-panel-navigation-tab[data-tab="content"]').first();
        if (await contentTab.isVisible({ timeout: 300 }).catch(() => false)) {
          const isActive = await contentTab.evaluate((el) => el.classList.contains("elementor-active")).catch(() => true);
          if (!isActive) {
            await contentTab.click({ timeout: 2000 }).catch(() => undefined);
            await page.waitForTimeout(300).catch(() => undefined);
          }
        }
      };

      // ERR-021: Iterate across ranked CTA candidates in DIFFERENT sections until one
      // ACTUALLY opens an editable panel (preferably with Content Text/URL inputs).
      // Never randomly annotate an unclickable/greyed-out section!
      let verifiedPick: El5Cand | null = null;
      let fallbackOpenedPick: El5Cand | null = null;

      for (let c = 0; c < candidates.length; c++) {
        const cand = candidates[c];
        const inPage = cand.doc === "page";

        // Mark ONLY this candidate and scroll it into view
        const scrolled = await (inPage
          ? page.evaluate((idx: number) => {
              const old = document.querySelectorAll("[data-el5btn='1']");
              for (let i = 0; i < old.length; i++) old[i].removeAttribute("data-el5btn");
              const el = document.querySelector(`[data-el5-cand="${idx}"]`) as HTMLElement | null;
              if (!el) return false;
              el.scrollIntoView({ block: "center", inline: "nearest" });
              el.setAttribute("data-el5btn", "1");
              (document as unknown as { __el5btn?: Element }).__el5btn = el;
              return true;
            }, cand.idx)
          : frame.evaluate((idx: number) => {
              const old = document.querySelectorAll("[data-el5btn='1']");
              for (let i = 0; i < old.length; i++) old[i].removeAttribute("data-el5btn");
              const el = document.querySelector(`[data-el5-cand="${idx}"]`) as HTMLElement | null;
              if (!el) return false;
              el.scrollIntoView({ block: "center", inline: "nearest" });
              el.setAttribute("data-el5btn", "1");
              (document as unknown as { __el5btn?: Element }).__el5btn = el;
              return true;
            }, cand.idx)
        ).catch(() => false);
        if (!scrolled) continue;

        if (!cand.label) {
          for (let t = 0; t < 4 && !cand.label; t++) {
            await page.waitForTimeout(350).catch(() => undefined);
            const late = await (inPage
              ? page.evaluate(() => {
                  const b = document.querySelector("[data-el5btn='1']") as HTMLElement | null;
                  return b ? ((b.innerText || "").replace(/\s+/g, " ").trim().slice(0, 40)) : "";
                })
              : frame.evaluate(() => {
                  const b = document.querySelector("[data-el5btn='1']") as HTMLElement | null;
                  return b ? ((b.innerText || "").replace(/\s+/g, " ").trim().slice(0, 40)) : "";
                })
            ).catch(() => "");
            if (late) cand.label = late;
          }
        }

        const readMark = () => {
          const doc = document as unknown as { __el5btn?: Element };
          const b = (doc.__el5btn || document.querySelector("[data-el5btn='1']")) as HTMLElement | null;
          if (!b) return null;
          const r = b.getBoundingClientRect();
          return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height), vw: window.innerWidth, vh: window.innerHeight };
        };
        let rect: { left: number; top: number; width: number; height: number } | null = null;
        for (let t = 0; t < 5; t++) {
          const cur = await (inPage ? page.evaluate(readMark) : frame.evaluate(readMark)).catch(() => null);
          if (cur && cur.left < cur.vw && cur.top < cur.vh && cur.left + cur.width > 0 && cur.top + cur.height > 0) {
            if (rect && rect.left === cur.left && rect.top === cur.top && rect.width === cur.width && rect.height === cur.height) { rect = cur; break; }
            rect = cur;
          }
          await page.waitForTimeout(300).catch(() => undefined);
        }
        const off = inPage
          ? { left: 0, top: 0 }
          : await page.evaluate(() => {
              const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
              if (!f) return null;
              const r = f.getBoundingClientRect();
              return { left: r.left, top: r.top };
            }).catch(() => null);

        if (!off || !rect) continue;

        const pointsFn = () => {
          const doc = document as unknown as { __el5btn?: Element };
          const heroEl = (doc.__el5btn || document.querySelector("[data-el5btn='1']")) as HTMLElement | null;
          if (!heroEl) return null;
          const r = heroEl.getBoundingClientRect();
          const cands = [
            { x: r.left + r.width / 2, y: r.top + r.height / 2 },
            { x: r.left + r.width * 0.3, y: r.top + r.height / 2 },
            { x: r.left + r.width * 0.7, y: r.top + r.height / 2 },
            { x: r.left + r.width / 2, y: r.top + r.height * 0.75 },
          ];
          const pts: { x: number; y: number; coveredBy: string }[] = [];
          for (const p of cands) {
            const top = document.elementFromPoint(p.x, p.y) as HTMLElement | null;
            if (!top) { pts.push({ x: p.x, y: p.y, coveredBy: "nothing" }); continue; }
            const host = top.closest("[data-element_type]") as HTMLElement | null;
            const overlay = top.closest(".elementor-element-overlay, .elementor-element") as HTMLElement | null;
            const heroHost = heroEl.closest("[data-id]") as HTMLElement | null;
            const overlayHost = overlay ? (overlay.closest("[data-id]") as HTMLElement | null) : null;
            const ok =
              (host !== null && (host === heroEl || host.contains(heroEl) || heroEl.contains(host))) ||
              (heroHost !== null && overlayHost !== null && heroHost === overlayHost);
            pts.push({
              x: p.x, y: p.y,
              coveredBy: ok ? "" : ((top.tagName || "?") + "." + ((((top.className || "") as unknown as string).toString().split(" ")[0]) || "")).slice(0, 60),
            });
          }
          return { pts };
        };

        const isPanelSelected = (s: { type: string; widget: string; panel: string }): boolean => {
          const p = (s.panel || "").trim().toLowerCase();
          if (!p || p === "elements" || p === "widgets" || p === "empty" || p === "no-panel-title" || p === "unknown") {
            return false;
          }
          return true;
        };

        const points = await (inPage ? page.evaluate(pointsFn) : frame.evaluate(pointsFn)).catch(() => null);
        let selected = false;
        let lastSel = { type: "none", widget: "", panel: "Elements" };

        if (points) {
          for (let i = 0; i < points.pts.length && !selected; i++) {
            const p = points.pts[i];
            if (p.coveredBy) {
              process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] cand #${c} point #${i} covered by ${p.coveredBy}\n`);
              continue;
            }
            await page.mouse.click(off.left + p.x, off.top + p.y).catch(() => undefined);
            await page.waitForTimeout(450).catch(() => undefined);
            lastSel = await readSel();
            process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] cand #${c} click #${i} selected=${lastSel.type}/${lastSel.widget} panel="${lastSel.panel}"\n`);
            if (isPanelSelected(lastSel)) selected = true;
          }
        }
        if (!selected && cand.wid && !inPage) {
          const pencil = frame.locator(`[data-id="${cand.wid}"] .elementor-editor-element-edit`).first();
          if (await pencil.isVisible({ timeout: 500 }).catch(() => false)) {
            await pencil.click({ timeout: 2500 }).catch(() => undefined);
            await page.waitForTimeout(450).catch(() => undefined);
            lastSel = await readSel();
            if (isPanelSelected(lastSel)) selected = true;
          }
        }
        if (!selected && !inPage) {
          const marked = frame.locator('[data-el5btn="1"]').first();
          if (await marked.count().catch(() => 0)) {
            await marked.click({ timeout: 4000, force: true }).catch(() => undefined);
            await page.waitForTimeout(550).catch(() => undefined);
            lastSel = await readSel();
            process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] cand #${c} locator click selected=${lastSel.type}/${lastSel.widget} panel="${lastSel.panel}"\n`);
            if (isPanelSelected(lastSel)) selected = true;
          }
        }
        if (!selected && cand.wid) {
          const apiOk = await page.evaluate((targetId: string) => {
            const w = window as unknown as {
              elementor?: { getContainer?: (id: string) => unknown };
              $e?: { run?: (cmd: string, args: { container: unknown }) => void };
            };
            const container = w.elementor?.getContainer?.(targetId);
            if (container && w.$e?.run) {
              try {
                w.$e.run("document/elements/select", { container });
                return true;
              } catch { /* ignore */ }
            }
            return false;
          }, cand.wid).catch(() => false);
          if (apiOk) {
            await page.waitForTimeout(450).catch(() => undefined);
            lastSel = await readSel();
            process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] cand #${c} $e select panel="${lastSel.panel}"\n`);
            if (isPanelSelected(lastSel)) selected = true;
          }
        }

        if (!selected) {
          process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] cand #${c} "${cand.label}" (wid=${cand.wid}) NOT clickable (panel="${lastSel.panel}"), moving to next section\n`);
          continue;
        }

        await ensureContentTab();
        const hasEditableControl = await page.locator(EL5_ANY_CONTROL_SEL).first().isVisible({ timeout: 600 }).catch(() => false);
        if (hasEditableControl) {
          verifiedPick = cand;
          process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] verified clickable CTA cand #${c} "${cand.label}" (wid=${cand.wid}) panel="${lastSel.panel}"\n`);
          break;
        }

        // Panel opened (e.g. a third-party widget with custom input names), remember as backup
        // while still checking if another section has a standard editable button widget.
        if (!fallbackOpenedPick) {
          fallbackOpenedPick = cand;
        }
        process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] cand #${c} "${cand.label}" opened panel="${lastSel.panel}" without standard Text/URL control; checking other sections first\n`);
      }

      // If no candidate had standard Text/URL controls, re-select the first clickable panel candidate
      if (!verifiedPick && fallbackOpenedPick) {
        verifiedPick = fallbackOpenedPick;
        const inPage = verifiedPick.doc === "page";
        await (inPage ? page : frame).evaluate((idx: number) => {
          const old = document.querySelectorAll("[data-el5btn='1']");
          for (let i = 0; i < old.length; i++) old[i].removeAttribute("data-el5btn");
          const el = document.querySelector(`[data-el5-cand="${idx}"]`) as HTMLElement | null;
          if (el) {
            el.scrollIntoView({ block: "center", inline: "nearest" });
            el.setAttribute("data-el5btn", "1");
            (document as unknown as { __el5btn?: Element }).__el5btn = el;
          }
        }, verifiedPick.idx).catch(() => undefined);
        if (verifiedPick.wid) {
          await page.evaluate((targetId: string) => {
            const w = window as unknown as {
              elementor?: { getContainer?: (id: string) => unknown };
              $e?: { run?: (cmd: string, args: { container: unknown }) => void };
            };
            const container = w.elementor?.getContainer?.(targetId);
            if (container && w.$e?.run) {
              try { w.$e.run("document/elements/select", { container }); } catch { /* ignore */ }
            }
          }, verifiedPick.wid).catch(() => undefined);
          await page.waitForTimeout(450).catch(() => undefined);
          await ensureContentTab();
        }
      }

      if (!verifiedPick) {
        // ERR-021: Never leave a dead unclickable marker behind to be randomly annotated!
        await frame.evaluate(() => {
          const old = document.querySelectorAll("[data-el5btn='1'], [data-el5-cand]");
          for (let i = 0; i < old.length; i++) {
            old[i].removeAttribute("data-el5btn");
            old[i].removeAttribute("data-el5-cand");
          }
          delete (document as unknown as { __el5btn?: Element }).__el5btn;
        }).catch(() => undefined);
        await page.evaluate(() => {
          const old = document.querySelectorAll("[data-el5btn='1'], [data-el5-cand]");
          for (let i = 0; i < old.length; i++) {
            old[i].removeAttribute("data-el5btn");
            old[i].removeAttribute("data-el5-cand");
          }
          delete (document as unknown as { __el5btn?: Element }).__el5btn;
        }).catch(() => undefined);
        lockedButton = null;
        el5SelectionVerifiedByPage.set(page, false);
        process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] no clickable CTA button found across ${candidates.length} candidate(s) (${diag || "unclickable"})\n`);
        throw new El5FigureError(
          `section-3-elementor-5: ${stepKey} could not find any clickable/editable CTA button on the canvas (tried ${candidates.length} candidate(s)); no figure was taken`,
        );
      }

      el5SelectionVerifiedByPage.set(page, true);
      if (verifiedPick.wid) {
        lockedButton = { id: verifiedPick.wid, label: verifiedPick.label };
        process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] locked id=${verifiedPick.wid} label="${verifiedPick.label}"\n`);
      }
      {
        const table = await frame.evaluate(() => {
          try {
            return (window as unknown as { __el5table?: unknown }).__el5table as { text: string; href: string; score: number }[];
          } catch { return []; }
        }).catch(() => []);
        process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] buttons=${JSON.stringify(table || []).slice(0, 400)}\n`);
      }
      // Close the Structure/navigator popup when open: it covers the canvas.
      // Flat body: no nested helpers (they get __name-wrapped and throw).
      const structClosed = await page.evaluate(() => {
        const cands = document.querySelectorAll("button, [role='button']");
        for (let i = 0; i < cands.length; i++) {
          const b = cands[i] as HTMLElement;
          const aria = (((b.getAttribute("aria-label") || "").trim() || "").toLowerCase());
          const title = (((b.getAttribute("title") || "").trim() || "").toLowerCase());
          let isClose = aria === "close" || title === "close";
          if (!isClose) {
            const txt = ((b as HTMLElement).innerText || "").trim();
            if (txt === "×" || txt === "x" || txt === "Close") isClose = true;
          }
          if (!isClose) {
            const cls = ((((b as HTMLElement).className || "") as unknown as string).toString() || "").toLowerCase();
            if (cls.indexOf("close") !== -1) isClose = true;
          }
          if (!isClose) {
            const icon = b.querySelector("i,svg");
            if (icon) {
              const ic = ((((icon as HTMLElement).className || "") as unknown as string).toString() || "").toLowerCase();
              if (ic.indexOf("close") !== -1) isClose = true;
            }
          }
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
        process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] structure popup=${structClosed}\n`);
        await page.waitForTimeout(300).catch(() => undefined);
      }
    }
    if (stepKey === "edit-button-text" || stepKey === "set-button-url") {
      // Support both standard Elementor (`data-setting='text'` / `url`) AND third-party widget packs
      // (The Plus Addons, Jeg Kit, ElementsKit, Royal Addons, Atomic v4) via AI-assisted panel control resolution.
      const role = stepKey === "edit-button-text" ? "button-text" : "button-url";
      const standardSel =
        stepKey === "edit-button-text"
          ? "input[data-setting='text'], input[data-setting='button_text'], input[data-setting='btn_text'], input[data-setting$='_button_text']"
          : "input[data-setting='url'], input[placeholder*='URL' i], input[placeholder*='http' i], input[type='url']";

      let resolvedSelector = standardSel;
      let controlVisible = await page.locator(standardSel).first().isVisible().catch(() => false);
      if (!controlVisible) {
        const editBtn = lockedButton?.id
          ? frame.locator(`[data-id="${lockedButton.id}"] .elementor-editor-element-edit`).first()
          : frame.locator(".elementor-editor-element-edit, [data-tooltip='Edit']").first();
        if (await editBtn.isVisible().catch(() => false)) {
          await editBtn.click({ timeout: 4000 }).catch(() => undefined);
          await page.waitForTimeout(500).catch(() => undefined);
        }
      }
      await dismissBlockingModals(page, `el5:${stepKey}:panel`);

      for (let t = 0; t < 6 && !controlVisible; t++) {
        controlVisible = await page.locator(standardSel).first().isVisible().catch(() => false);
        if (!controlVisible) {
          const aiCtrl = await aiSelectPanelInputControl(page, role, lockedButton?.label);
          if (aiCtrl) {
            resolvedSelector = aiCtrl.selector;
            controlVisible = true;
            break;
          }
          await page.waitForTimeout(450).catch(() => undefined);
        }
      }

      process.stdout.write(`[section-3-elementor-5:prepare:${stepKey}] control visible=${controlVisible} (${resolvedSelector})\n`);
      if (!controlVisible) {
        throw new El5FigureError(
          `section-3-elementor-5: ${stepKey} did not expose its Content control after selecting the CTA button; no figure was taken`,
        );
      }

      // Discover real internal links from the page so 10.3 never types fake https://example.test/demo
      const internalUrls = await frame
        .evaluate(() => {
          const anchors = document.querySelectorAll("a[href]");
          const urls: string[] = [];
          for (let i = 0; i < anchors.length && urls.length < 12; i++) {
            const href = (anchors[i] as HTMLAnchorElement).href || "";
            if (href && href.startsWith("http") && href.indexOf("wp-admin") === -1 && href.indexOf("wp-login") === -1) {
              urls.push(href);
            }
          }
          return urls;
        })
        .catch(() => [] as string[]);

      const field = page.locator(resolvedSelector).first();
      await field.scrollIntoViewIfNeeded().catch(() => undefined);
      const prev = el5OriginalInputsByPage.get(page) || {};
      const currentVal = await field.inputValue().catch(() => "");

      if (stepKey === "edit-button-text") {
        if (prev.text === undefined) {
          prev.text = currentVal;
          prev.textSelector = resolvedSelector;
          el5OriginalInputsByPage.set(page, prev);
        }
        const contextual = await resolveContextualDemoValues({
          siteUrl: typeof page.url === "function" ? page.url() : "https://example.com",
          originalButtonLabel: prev.text || lockedButton?.label || currentVal,
          candidateInternalUrls: internalUrls,
        });
        await field.fill(contextual.buttonLabel).catch(() => undefined);
        await field.dispatchEvent("input").catch(() => undefined);
        await page.waitForTimeout(350).catch(() => undefined);
      } else {
        if (prev.url === undefined) {
          prev.url = currentVal;
          prev.urlSelector = resolvedSelector;
          el5OriginalInputsByPage.set(page, prev);
        }
        const contextual = await resolveContextualDemoValues({
          siteUrl: typeof page.url === "function" ? page.url() : "https://example.com",
          originalButtonLabel: prev.text || lockedButton?.label,
          candidateInternalUrls: internalUrls,
        });
        await field.fill(contextual.buttonUrl).catch(() => undefined);
        await field.dispatchEvent("input").catch(() => undefined);
        await page.waitForTimeout(350).catch(() => undefined);
      }
    }
  } catch (error) {
    if (error instanceof El5FigureError) throw error;
    // Non-fatal.
  }
}

/** Restore unsaved button edits in-place (<150ms, ZERO reload).
 *  Keep the button selected across 10.1 -> 10.2 -> 10.3; revert values after 10.3. */
export async function restoreEl5Step(page: Page, stepKey: string): Promise<void> {
  try {
    if (stepKey === "set-button-url") {
      const orig = el5OriginalInputsByPage.get(page);
      el5OriginalInputsByPage.delete(page);
      if (orig?.text !== undefined) {
        const tf = page.locator(orig.textSelector || "input[data-setting='text']").first();
        if (await tf.isVisible({ timeout: 500 }).catch(() => false)) {
          await tf.fill(orig.text).catch(() => undefined);
          await tf.dispatchEvent("input").catch(() => undefined);
        }
      }
      if (orig?.url !== undefined) {
        const uf = page.locator(orig.urlSelector || "input[data-setting='url'], input[placeholder*='URL' i]").first();
        if (await uf.isVisible({ timeout: 500 }).catch(() => false)) {
          await uf.fill(orig.url).catch(() => undefined);
          await uf.dispatchEvent("input").catch(() => undefined);
        }
      }
      lockedButton = null;
      await resetEditorWorkspace(page, { tag: "el5:restore:final" });
    }
  } catch {
    // Non-fatal.
  }
}

export interface El5AnnotationResult {
  count: number;
  labels: string[];
}

async function mainDocBox(page: Page, wantText: string): Promise<{ left: number; top: number; width: number; height: number } | null> {
  // Flat body: prefer AI/prepare-marked panel input first, then scan #elementor-panel controls & titles.
  return page.evaluate((want) => {
    const markedAttr = want === "text" ? "ai-button-text" : "ai-button-url";
    const markedInput = document.querySelector(`#elementor-panel [data-guidebook-input="${markedAttr}"]`) as HTMLElement | null;
    if (markedInput) {
      const ms = window.getComputedStyle(markedInput);
      const mr = markedInput.getBoundingClientRect();
      if (ms.display !== "none" && ms.visibility !== "hidden" && mr.width >= 10 && mr.height >= 10) {
        return { left: mr.left, top: mr.top, width: mr.width, height: mr.height };
      }
    }
    const panel = document.querySelector("#elementor-panel");
    if (panel) {
      // Strictly match actual text/URL inputs only — NEVER <button> elements such as the Elementor AI sparkle icon (.e-ai-button) or Dynamic Tags icon (ERR-009)!
      const els = panel.querySelectorAll(
        "input:not([type='hidden']):not([type='checkbox']):not([type='radio']):not([type='button']):not([type='submit']), textarea, [contenteditable='true']",
      );
      for (let i = 0; i < els.length; i++) {
        const el = els[i] as HTMLElement;
        if (el.id === "elementor-panel-elements-search-input") continue;
        if (el.closest(".e-ai-button, [class*='ai-button'], [class*='dynamic-tag']")) continue;
        const wrap = el.closest(".elementor-control, .MuiFormControl-root") as HTMLElement | null;
        const titleEl = wrap ? (wrap.querySelector(".elementor-control-title, label") as HTMLElement | null) : null;
        const titleTxt = titleEl ? (titleEl.innerText || titleEl.textContent || "").trim().toLowerCase() : "";
        if (want === "text" && titleTxt.indexOf("hover") !== -1) continue;
        const label =
          titleTxt +
          " " +
          ((el as HTMLInputElement).placeholder || "") +
          " " +
          ((el as HTMLInputElement).value || "") +
          " " +
          (el.getAttribute("data-setting") || "");
        const hit =
          label.toLowerCase().indexOf(want.toLowerCase()) !== -1 ||
          (want === "url" && label.toLowerCase().indexOf("link") !== -1) ||
          (el.innerText || "").indexOf(want) !== -1;
        if (!hit) continue;
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const r = el.getBoundingClientRect();
        if (r.width < 50 || r.height < 16) continue;
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      }
    }
    return null;
  }, wantText).catch(() => null) as Promise<{ left: number; top: number; width: number; height: number } | null>;
}

async function frameButtonBox(page: Page): Promise<{ left: number; top: number; width: number; height: number } | null> {
  const readMarked = () => {
    const doc = document as unknown as { __el5btn?: Element };
    const b = (doc.__el5btn || document.querySelector("[data-el5btn='1']")) as HTMLElement | null;
    if (!b) return null;
    b.scrollIntoView({ block: "center", inline: "nearest" });
    const r = b.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return null;
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  };
  const frame = await editorFrame(page);
  if (frame) {
    // Prefer prepare's exact marked pick ([data-el5btn='1']) FIRST and scroll IT into view
    // (never scroll to the first button from page top before checking [data-el5btn='1']!).
    const m = await frame.evaluate(readMarked).catch(() => null);
    if (m) {
      await page.waitForTimeout(300).catch(() => undefined);
      const settled = await frame.evaluate(readMarked).catch(() => m);
      const rect = settled || m;
      const off = await page.evaluate(() => {
        const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
        if (!f) return null;
        const b = f.getBoundingClientRect();
        return { left: b.left, top: b.top };
      }).catch(() => null);
      if (off) return { left: rect.left + off.left, top: rect.top + off.top, width: rect.width, height: rect.height };
    }
  }
  // Main-document pick: the canvas sometimes renders outside the preview
  // iframe, already in page coordinates.
  const pm = await page.evaluate(readMarked).catch(() => null);
  if (pm) return pm;
  if (!frame) return null;
  const r = await frame.evaluate(() => {
    const root = (document.querySelector(
      '.elementor-edit-area, [data-elementor-type="wp-page"], [data-elementor-type="page"], .elementor-section-wrap',
    ) || document.body) as HTMLElement;
    const els = root.querySelectorAll("a.elementor-button, .elementor-button");
    for (let i = 0; i < els.length; i++) {
      const h = els[i] as HTMLElement;
      if (h.closest('header,footer,.elementor-location-header,.elementor-location-footer')) continue;
      const b = h.getBoundingClientRect();
      if (b.width > 40 && b.height > 10) return { left: b.left, top: b.top, width: b.width, height: b.height };
    }
    return null;
  }).catch(() => null) as { left: number; top: number; width: number; height: number } | null;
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

export async function annotateEl5Step(page: Page, stepKey: string): Promise<El5AnnotationResult> {
  const labels: Record<string, string> = {
    "select-button": "CTA Button",
    "edit-button-text": "Button Text",
    "set-button-url": "Button Link",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-3-elementor-5: unknown step "${stepKey}"`);
  // Words follow the site: the heading prints the real button label
  // (Get a Quote on Earthen, VIEW PRODUCTS on gx), never a hardcoded name.
  let realLabel = label;
  if (stepKey === "select-button") {
    const readLabel = () => {
      const doc = document as unknown as { __el5btn?: Element };
      const marked = (doc.__el5btn || document.querySelector("[data-el5btn='1']")) as HTMLElement | null;
      const markedText = marked ? (((marked as HTMLElement).innerText || "").replace(/\s+/g, " ").trim().slice(0, 40)) : "";
      if (markedText) return markedText;
      const ed = document.querySelector(".elementor-element-editable") as HTMLElement | null;
      return ed ? (((ed as HTMLElement).innerText || "").replace(/\s+/g, " ").trim().slice(0, 40)) : "";
    };
    const frame = await editorFrame(page);
    let found = frame ? await frame.evaluate(readLabel).catch(() => "") : "";
    if (!found) found = await page.evaluate(readLabel).catch(() => "");
    if (found) {
      realLabel = found;
      process.stdout.write(`[section-3-elementor-5:annotate:${stepKey}] label="${realLabel}"\n`);
    }
  }
    if (stepKey === "select-button" && el5SelectionVerifiedByPage.get(page) === false) {
    process.stdout.write(`[section-3-elementor-5:annotate:${stepKey}] selection was not verified; refusing to annotate unclickable button\n`);
    return { count: 0, labels: [] };
  }
  const box = stepKey === "select-button"
    ? await frameButtonBox(page)
    : await mainDocBox(page, stepKey === "edit-button-text" ? "text" : "url");
  if (!box) return { count: 0, labels: [] };
  // A box fully outside the viewport would photograph as "no annotation":
  // fail loudly instead so the step records a reason.
  const vp = page.viewportSize();
  const vw0 = vp?.width ?? 1280;
  const vh0 = vp?.height ?? 800;
  if (box.left >= vw0 || box.top >= vh0 || box.left + box.width <= 0 || box.top + box.height <= 0) {
    process.stdout.write(`[section-3-elementor-5:annotate:${stepKey}] box off-screen, failing loudly\n`);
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
        // Tiny control with no side room: pin a down-pointer overlapping
        // its top edge instead of drawing nothing.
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
  return { count: 1, labels: [realLabel] };
}

export async function captureEl5Screenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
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

export interface El5RenderArgs {
  domain: string;
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

export function renderButtonsSection(args: El5RenderArgs): string {
  const { steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 10. Update Buttons and Links\n\n`;
  md += `Buttons are widgets: select one, rewrite its label, repoint its link.\n\n`;
  const keys = ["select-button", "edit-button-text", "set-button-url"];
  const sectionHeadings = ["Select the CTA Button", "Button Text", "Button Link"];
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el5-${keys[i]}`);
    const headingTitle = sectionHeadings[i];
    const scrapedBtnName = i === 0 ? step?.step.labels?.[0] : undefined;
    const baseInstruction = step?.step.instruction || "";
    const instruction =
      i === 0 && scrapedBtnName && scrapedBtnName !== "CTA Button" && !baseInstruction.includes(`"${scrapedBtnName}"`)
        ? baseInstruction.replace("call-to-action button", `call-to-action button (such as **${scrapedBtnName}**)`)
        : baseInstruction;
    md += `### 10.${i + 1} ${headingTitle}\n`;
    md += `${instruction}\n\n`;
    md += renderScreenshot(step, step?.step.title || headingTitle, `10.${i + 1}`) || missingNote;
  }
  return md;
}

export const el5Section: SectionModule = {
  id: "section-3-elementor-5",
  title: "Update Buttons and Links",
  guideTitle: "10. Update Buttons and Links",
  tocLine: `- [10. Update Buttons and Links](#10-update-buttons-and-links)`,
  takes: [{ key: "steps", slot: "el5", match: (s) => isEl5Step(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderButtonsSection({
      domain: ctx.domain,
      steps: taken.steps,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildEl5Steps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isEl5Step(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isEl5Step(s.step));
  },
};
