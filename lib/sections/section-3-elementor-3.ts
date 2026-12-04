import type { Frame, Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";
import { closeFloatingStructurePanel, dismissBlockingModals, ensureEditorBootedFast, resetEditorWorkspace, stabilizeCanvasAnimations } from "./editor-recovery";
import { resolveContextualDemoValues } from "../ai/contextual-edits";
import { aiSelectPanelInputControl } from "../ai/vision-annotator";

/**
 * Section 3 Elementor 3 — Edit text inline (section-3-elementor-3.ts).
 *
 * Click a headline on the canvas, type new wording, click outside to apply.
 * Canvas elements live inside #elementor-preview-iframe: interaction uses the
 * frame, boxes are drawn in the main document offset by the iframe rect.
 * Mirrors section-3-elementor-1.ts patterns. Verified live on gx.site.
 */

export const EL3_SECTION_TITLE = "8. Edit Text Inline";

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

export function isEl3Step(step: PlanStep): boolean {
  if (step.id.startsWith("el3-")) return true;
  const h = identityHaystack(step);
  if (/wp-login|visit site|view site|live public website|edit\.php|upload\.php|nav-menus|editor overview|el1-|el2-|el4-|el5-|el6-|el7-|el8-|el9-|el10-|el11-/i.test(h)) return false;
  return /inline text|edit text|hero headline|type.*wording/i.test(`${step.title} ${step.sectionTitle}`);
}

function el3Step(
  id: string,
  stepNumber: number,
  title: string,
  instruction: string,
  action: PlanStep["action"],
  highlightSelectors: string[],
  labels: string[],
  calloutNote: string,
): PlanStep {
  return {
    id: `el3-${id}`,
    stepNumber,
    sectionTitle: EL3_SECTION_TITLE,
    title,
    instruction,
    urlPath: "post.php?post=24&action=elementor",
    action,
    highlightSelectors,
    labels,
    figureCaption: `Figure ${stepNumber} — ${title}`,
    calloutNote,
  };
}

export const buildEl3Steps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps = [
    el3Step("select-heading", i++, "Select the Hero Headline", "Click the big hero headline [Hero Headline] on the canvas to select it for editing.",
      "click", ["#elementor-preview-iframe"], ["Hero Headline"], "The widget outline appears when selected."),
    el3Step("edit-text", i++, "Type the New Wording", "Type the replacement headline [Headline Text] directly on the canvas — no side panel needed.",
      "click", ["#elementor-preview-iframe"], ["Headline Text"], "Keep headlines under 8 words for impact."),
    el3Step("confirm-change", i++, "Confirm the Change", "Click any blank area of the canvas to finish editing. The headline keeps your wording, but it is not live until you click Publish.",
      "click", ["#elementor-preview-iframe"], ["Confirm Area"], "Unsaved until Publish — nothing goes live yet."),
  ];
  return { steps, nextIndex: i };
};

async function editorFrame(page: Page) {
  const el = await page.$("#elementor-preview-iframe");
  if (!el) return null;
  return el.contentFrame().catch(() => null);
}

/**
 * Pick the hero headline by on-screen size, not DOM order: the hero is
 * almost always the largest text, while first-in-DOM varies per site (a
 * hidden header node on one site, the hero on another). Returns the match
 * index for nth-locators plus a text snippet for logs. Flat evaluate.
 */
async function pickHeroHeading(frame: Frame, reuseLocked = false): Promise<{ index: number; snippet: string } | null> {
  // Always reset canvas scroll to the very top before measuring hero fold unless reusing locked element
  if (!reuseLocked) {
    await frame
      .evaluate(() => {
        window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
      })
      .catch(() => undefined);
  }
  return frame.evaluate((wantReuse) => {
    const sel = "h1, h2, h3, .elementor-heading-title, [data-e-type*='heading']";
    const els = document.querySelectorAll(sel);
    if (wantReuse) {
      for (let i = 0; i < els.length; i++) {
        const el = els[i] as HTMLElement;
        if (el.getAttribute("data-el3hero") === "1") {
          const st = window.getComputedStyle(el);
          const r = el.getBoundingClientRect();
          if (st.display !== "none" && st.visibility !== "hidden" && r.width >= 20 && r.height >= 12) {
            return { index: i, snippet: (el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 60) };
          }
        }
      }
    }
    const old = document.querySelectorAll("[data-el3hero='1']");
    for (let i = 0; i < old.length; i++) old[i].removeAttribute("data-el3hero");
    const vh = window.innerHeight || 1000;
    let bestHeroIdx = -1;
    let bestHeroScore = -Infinity;
    let bestAnyIdx = -1;
    let bestAnyScore = -Infinity;
    for (let i = 0; i < els.length; i++) {
      const h = els[i] as HTMLElement;
      if (h.closest("header, footer, nav, .elementor-location-header, .elementor-location-footer, [data-elementor-type='header'], [data-elementor-type='footer']")) continue;
      // Skip nested child if parent is already matched in els (prevents double-scoring Atomic wrappers)
      if (h.parentElement && h.parentElement.matches(sel)) continue;
      const style = window.getComputedStyle(h);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) continue;
      const r = h.getBoundingClientRect();
      if (r.width < 24 || r.height < 14) continue;
      const text = (h.innerText || "").replace(/\s+/g, " ").trim();
      if (text.length < 3) continue;

      const docTop = r.top + window.scrollY;
      const tag = h.tagName.toUpperCase();
      const fontSize = parseFloat(style.fontSize || "16") || 16;
      const area = Math.min(r.width * r.height, 260_000);

      let score = area * 0.25 + fontSize * 2000;
      if (tag === "H1") score += 90_000;
      else if (tag === "H2") score += 65_000;
      else if (tag === "H3") score += 20_000;
      else if (tag === "H4" || tag === "H5" || tag === "H6") score -= 45_000;
      if (h.closest(".elementor-cta, [class*='cta-card'], [class*='counter']")) score -= 40_000;

      // Hard Hero-Zone priority (ERR-010): any heading in the top hero fold (docTop <= 950px)
      // ALWAYS beats a below-the-fold H1/CTA banner at the bottom of the page!
      if (docTop >= -20 && docTop <= Math.max(920, vh * 0.92)) {
        const foldBonus = docTop <= vh * 0.58 ? 45_000 : 10_000;
        if (score + foldBonus > bestHeroScore) {
          bestHeroScore = score + foldBonus;
          bestHeroIdx = i;
        }
      }
      if (score > bestAnyScore) {
        bestAnyScore = score;
        bestAnyIdx = i;
      }
    }
    const chosenIdx = bestHeroIdx >= 0 ? bestHeroIdx : bestAnyIdx;
    if (chosenIdx < 0) return null;
    const el = els[chosenIdx] as HTMLElement;
    try { el.setAttribute("data-el3hero", "1"); } catch { /* ignore */ }
    return { index: chosenIdx, snippet: (el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 60) };
  }, reuseLocked).catch(() => null);
}

/** Largest visible match in the frame: prefers the tagged hero heading, then
 *  largest above-the-fold heading outside header/footer. */
async function largestFrameBox(
  page: Page,
  cssText: string,
): Promise<{ left: number; top: number; width: number; height: number } | null> {
  const frame = await editorFrame(page);
  if (!frame) return null;
  const box = await frame.evaluate(
    ({ css }) => {
      const tagged = document.querySelector("[data-el3hero='1']") as HTMLElement | null;
      if (tagged && tagged.isConnected) {
        const st = window.getComputedStyle(tagged);
        const tr = tagged.getBoundingClientRect();
        if (st.display !== "none" && st.visibility !== "hidden" && tr.width >= 10 && tr.height >= 10) {
          return { left: tr.left, top: tr.top, width: tr.width, height: tr.height };
        }
      }
      const els = document.querySelectorAll(css);
      const vh = window.innerHeight || 1000;
      let bestFold: { left: number; top: number; width: number; height: number } | null = null;
      let bestFoldArea = 0;
      let bestAny: { left: number; top: number; width: number; height: number } | null = null;
      let bestAnyArea = 0;
      for (let i = 0; i < els.length; i++) {
        const h = els[i] as HTMLElement;
        if (h.closest("header, footer, .elementor-location-header, .elementor-location-footer")) continue;
        const style = window.getComputedStyle(h);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const r = h.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) continue;
        const area = r.width * r.height;
        if (r.top >= -20 && r.top < vh * 0.85 && area > bestFoldArea) {
          bestFoldArea = area;
          bestFold = { left: r.left, top: r.top, width: r.width, height: r.height };
        }
        if (area > bestAnyArea) {
          bestAnyArea = area;
          bestAny = { left: r.left, top: r.top, width: r.width, height: r.height };
        }
      }
      return bestFold || bestAny;
    },
    { css: cssText },
  ).catch(() => null) as { left: number; top: number; width: number; height: number } | null;
  if (!box) return null;
  const off = await page.evaluate(() => {
    const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
    if (!f) return null;
    const r = f.getBoundingClientRect();
    return { left: r.left, top: r.top };
  }).catch(() => null);
  if (!off) return null;
  return { left: box.left + off.left, top: box.top + off.top, width: box.width, height: box.height };
}

/**
 * A genuinely empty part of the Elementor canvas. Confirming edits means
 * clicking blank canvas space, not Publish: box a clear area and never teach
 * the client that the two actions are the same. The caller fails loudly when
 * no clear area exists instead of falling back to the Publish control.
 */
async function emptyCanvasBox(
  page: Page,
): Promise<{ left: number; top: number; width: number; height: number } | null> {
  const frame = await editorFrame(page);
  if (!frame) return null;
  const box = await frame.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = 150;
    const h = 70;
    const blockSel =
      'a,button,input,textarea,select,label,h1,h2,h3,h4,h5,h6,p,li,img,svg,video,iframe,[contenteditable="true"],.elementor-button,.elementor-widget-heading,.elementor-widget-text-editor,.elementor-widget-image,.elementor-widget-button,.elementor-widget-icon,header,footer,#wpadminbar,.elementor-location-header,.elementor-location-footer,.elementor-element-overlay';
    const candidates: { left: number; top: number }[] = [
      { left: vw - w - 24, top: vh - h - 24 },
      { left: 24, top: vh - h - 24 },
      { left: vw - w - 24, top: Math.round(vh * 0.62) },
      { left: 24, top: Math.round(vh * 0.62) },
      { left: Math.round(vw / 2 - w / 2), top: vh - h - 24 },
    ];
    for (let top = vh - h - 24; top >= 60; top -= 40) {
      for (let left = vw - w - 24; left >= 24; left -= 40) {
        candidates.push({ left, top });
      }
    }
    for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
      const c = candidates[cIdx];
      if (c.left < 12 || c.top < 12 || c.left + w > vw - 12 || c.top + h > vh - 12) continue;
      const pts = [
        [c.left + 4, c.top + 4],
        [c.left + w - 4, c.top + 4],
        [c.left + 4, c.top + h - 4],
        [c.left + w - 4, c.top + h - 4],
        [c.left + w / 2, c.top + h / 2],
        [c.left + w / 2, c.top + 4],
        [c.left + w / 2, c.top + h - 4],
        [c.left + 4, c.top + h / 2],
        [c.left + w - 4, c.top + h / 2],
      ];
      let clear = true;
      for (let pIdx = 0; pIdx < pts.length; pIdx++) {
        const el = document.elementFromPoint(pts[pIdx][0], pts[pIdx][1]) as HTMLElement | null;
        if (!el || el.closest(blockSel)) {
          clear = false;
          break;
        }
      }
      if (clear) return { left: c.left, top: c.top, width: w, height: h };
    }
    return null;
  }).catch(() => null);
  if (!box) return null;
  const off = await page.evaluate(() => {
    const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
    if (!f) return null;
    const r = f.getBoundingClientRect();
    return { left: r.left, top: r.top };
  }).catch(() => null);
  if (!off) return null;
  return { left: box.left + off.left, top: box.top + off.top, width: box.width, height: box.height };
}

export async function waitForEl3Stable(page: Page): Promise<void> {
  await ensureEditorBootedFast(page, 15000);
  await page.waitForTimeout(250);
}

/** Original headline text + matched index per page, so contextual typing is reverted on the exact heading. */
const typedOriginalByPage = new WeakMap<object, { index: number; text: string; applied: string }>();
/** Original left-panel title input value when edited via sidebar (custom/addon heading widgets). */
const panelTitleOriginalByPage = new WeakMap<object, { selector: string; value: string; applied: string }>();
/** Remembers the applied headline between 8.2 (edit-text) and 8.3 (confirm-change) even after 8.2 reverts cleanly. */
const lastAppliedHeadlineByPage = new WeakMap<object, string>();

/** Apply a realistic AI-generated contextual headline to the hero heading (inline or AI-resolved left-panel input fallback). */
async function applyDemoHeadline(page: Page, frame: Frame, stepKey: string): Promise<void> {
  await stabilizeCanvasAnimations(page);
  await dismissBlockingModals(page, `el3:apply:${stepKey}`);
  // Reuse the EXACT top-fold hero headline locked during 8.1 so 8.2/8.3 never drift to a lower section (ERR-010)
  const pick = await pickHeroHeading(frame, true);
  const headingSel = "h1, h2, h3, .elementor-heading-title, [data-e-type*='heading']";
  const heading = pick
    ? frame.locator(headingSel).nth(pick.index)
    : frame.locator(headingSel).first();
  // Click the widget edit pencil first if visible so the left panel switches to "Edit Heading"
  try {
    if (typeof heading.hover === "function") {
      await heading.hover({ timeout: 3000 }).catch(() => undefined);
    }
    if (typeof heading.locator === "function") {
      const editPencil = heading.locator("xpath=ancestor::*[contains(@class,'elementor-widget')][1]//*[contains(@class,'elementor-editor-element-edit')]").first();
      if (await editPencil.isVisible({ timeout: 1200 }).catch(() => false)) {
        await editPencil.click({ timeout: 2000 }).catch(() => undefined);
        await page.waitForTimeout(400);
      }
    }
  } catch {
    // Non-fatal in minimal test mocks.
  }
  await heading.click({ timeout: 5000 }).catch(() => undefined);
  await page.waitForTimeout(300);
  await dismissBlockingModals(page, `el3:after-click:${stepKey}`);

  const focus = (await frame.evaluate(() => {
    const a = document.activeElement;
    if (!a) return "none";
    const h = a.closest ? a.closest("h1,h2,.elementor-heading-title,[contenteditable=\"true\"]") : null;
    if (h) return "in-heading";
    return (a.tagName || "?") + "." + ((a.className || "").toString().slice(0, 40));
  }).catch(() => "unknown")) || "unknown";
  const before = (await heading.innerText().catch(() => "")).replace(/\s*\|\s*$/, "").trim();
  const prevSaved = typedOriginalByPage.get(page) || panelTitleOriginalByPage.get(page);
  const pageUrl = typeof page.url === "function" ? page.url() : "https://example.com";
  const demoValues = await resolveContextualDemoValues({
    siteUrl: pageUrl,
    originalHeadline: prevSaved ? ("text" in prevSaved ? prevSaved.text : prevSaved.value) : before,
  });
  const replacementHeadline = prevSaved?.applied || lastAppliedHeadlineByPage.get(page) || demoValues.headline;
  lastAppliedHeadlineByPage.set(page, replacementHeadline);

  process.stdout.write(`[section-3-elementor-3:prepare:${stepKey}] picked ${pick ? `#${pick.index} "${pick.snippet}"` : "first-match fallback"} focus=${focus} -> "${replacementHeadline}"\n`);
  await heading.fill(replacementHeadline).catch(() => undefined);
  await page.waitForTimeout(400);
  let after = await heading.innerText().catch(() => "");
  if (after.trim() === before.trim() && focus === "in-heading") {
    await page.keyboard.press("ControlOrMeta+a").catch(() => undefined);
    await page.keyboard.type(replacementHeadline, { delay: 20 }).catch(() => undefined);
    await page.waitForTimeout(400);
    after = await heading.innerText().catch(() => after);
  }
  try {
    const search = page.locator("#elementor-panel-elements-search-input").first();
    const searchVal = await search.inputValue().catch(() => "");
    if (searchVal && searchVal === replacementHeadline) {
      await search.fill("").catch(() => undefined);
      process.stdout.write(`[section-3-elementor-3:prepare:${stepKey}] cleared leaked headline text from panel search\n`);
    }
  } catch {
    // Locator unsupported here; nothing to clean.
  }
  if (after.trim() !== before.trim()) {
    if (!typedOriginalByPage.has(page)) {
      typedOriginalByPage.set(page, { index: pick ? pick.index : -1, text: before, applied: replacementHeadline });
    }
    process.stdout.write(`[section-3-elementor-3:prepare:${stepKey}] headline changed ("${before.slice(0, 60)}" → "${after.slice(0, 60)}")\n`);
  } else {
    // AI-assisted fallback for custom/addon heading widgets (ElementsKit, Jeg Kit, The Plus Addons)
    try {
      const resolvedCtrl = await aiSelectPanelInputControl(page, "heading-text", before);
      const panelSel =
        resolvedCtrl?.selector ||
        "#elementor-controls input[data-setting*='title' i], #elementor-controls textarea[data-setting*='title' i]";
      const panelInput = page.locator(panelSel).first();
      if (await panelInput.isVisible({ timeout: 1500 }).catch(() => false)) {
        const origPanelVal = await panelInput.inputValue().catch(() => "");
        await panelInput.fill(replacementHeadline).catch(() => undefined);
        await panelInput.dispatchEvent("input").catch(() => undefined);
        await page.waitForTimeout(600);
        after = await heading.innerText().catch(() => after);
        if (after.trim() !== before.trim()) {
          if (!panelTitleOriginalByPage.has(page)) {
            panelTitleOriginalByPage.set(page, { selector: panelSel, value: origPanelVal, applied: replacementHeadline });
          }
          process.stdout.write(`[section-3-elementor-3:prepare:${stepKey}] headline changed via left-panel input ("${before.slice(0, 60)}" → "${after.slice(0, 60)}")\n`);
        } else {
          process.stdout.write(`[section-3-elementor-3:prepare:${stepKey}] typing had no effect, headline still "${before.slice(0, 60)}"\n`);
        }
      }
    } catch {
      process.stdout.write(`[section-3-elementor-3:prepare:${stepKey}] typing had no effect, headline still "${before.slice(0, 60)}"\n`);
    }
  }
}

/** Type new headline wording, then undo it so the demo leaves no trace. */
export async function prepareEl3Step(page: Page, stepKey: string): Promise<void> {
  await waitForEl3Stable(page);
  await closeFloatingStructurePanel(page, `el3:${stepKey}`);
  try {
    const frame = await editorFrame(page);
    if (!frame) return;
    // Exit Classic Elementor's hamburger settings menu if left open so widget clicks show "Edit Heading"
    try {
      if (await page.locator("#elementor-panel-page-menu").isVisible({ timeout: 400 }).catch(() => false)) {
        await page.locator("#elementor-panel-header-add-button").click({ timeout: 1500 }).catch(() => undefined);
        await page.waitForTimeout(250);
      }
    } catch {
      // Non-fatal in minimal test mocks.
    }
    if (stepKey === "select-heading") {
      // 8.1 shows the original hero headline BEFORE clicking it (Elements panel on left,
      // clean default headline on canvas, red box showing the reader what to click — matches g-17).
      await pickHeroHeading(frame);
      try {
        const addBtn = page.locator("#elementor-panel-header-add-button, header button[aria-label='Add Element']").first();
        if (await addBtn.isVisible({ timeout: 800 }).catch(() => false)) {
          await addBtn.click({ timeout: 1500 }).catch(() => undefined);
          await page.waitForTimeout(250);
        }
      } catch { /* ignore */ }
      if (page.mouse) {
        await page.mouse.move(10, 10).catch(() => undefined);
      }
      await page.waitForTimeout(300);
    } else if (stepKey === "edit-text") {
      await applyDemoHeadline(page, frame, stepKey);
    } else if (stepKey === "confirm-change") {
      // 8.3 says: "Click any blank area of the canvas to finish editing. The headline keeps your wording,
      // but it is not live until you click Publish." Ensure the edited wording is visibly on the canvas,
      // then actually click blank canvas space, blur inline editing, and move cursor away so no purple
      // selection/edit border remains around the headline.
      await applyDemoHeadline(page, frame, stepKey);
      const blank = await emptyCanvasBox(page).catch(() => null);
      if (blank && page.mouse) {
        await page.mouse.click(blank.left + blank.width / 2, blank.top + blank.height / 2).catch(() => undefined);
        await page.mouse.move(10, 10).catch(() => undefined);
        await page.waitForTimeout(300);
      } else {
        await page.keyboard.press("Escape").catch(() => undefined);
        await page.waitForTimeout(250);
      }
      // Return left panel to Elements drawer so it clearly shows editing has finished
      try {
        const addBtn = page.locator("#elementor-panel-header-add-button, header button[aria-label='Add Element']").first();
        if (await addBtn.isVisible({ timeout: 800 }).catch(() => false)) {
          await addBtn.click({ timeout: 1500 }).catch(() => undefined);
          await page.waitForTimeout(300);
        }
      } catch { /* ignore */ }
      // Clear inline-editing focus/selection ring inside the preview iframe so no purple border stays stuck
      await frame.evaluate(() => {
        try { window.getSelection()?.removeAllRanges(); } catch { /* ignore */ }
        const active = document.activeElement as HTMLElement | null;
        if (active && typeof active.blur === "function") active.blur();
        const edited = document.querySelectorAll(".elementor-element-editable, .elementor-inline-editing");
        for (let i = 0; i < edited.length; i++) {
          edited[i].classList.remove("elementor-element-editable");
        }
      }).catch(() => undefined);
      if (page.mouse) {
        await page.mouse.move(10, 10).catch(() => undefined);
      }
      await page.waitForTimeout(300);
    }
  } catch {
    // Non-fatal.
  }
}

/** Revert contextual typing immediately after each step so no dirty state leaks, and reset workspace after 8.3. */
export async function restoreEl3Step(page: Page, stepKey: string): Promise<void> {
  try {
    const panelOrig = panelTitleOriginalByPage.get(page);
    if (panelOrig !== undefined) {
      panelTitleOriginalByPage.delete(page);
      try {
        let panelInput = page.locator(panelOrig.selector).first();
        if (!(await panelInput.isVisible({ timeout: 800 }).catch(() => false))) {
          // 8.3 switched the left panel back to Elements; re-select the tagged hero heading to reopen Edit Heading.
          const frame = await editorFrame(page);
          if (frame) {
            await frame.locator("[data-el3hero='1']").first().click({ timeout: 3000 }).catch(() => undefined);
            await page.waitForTimeout(450);
          }
          panelInput = page.locator(panelOrig.selector).first();
        }
        if (await panelInput.isVisible({ timeout: 1500 }).catch(() => false)) {
          await panelInput.fill(panelOrig.value).catch(() => undefined);
          await panelInput.dispatchEvent("input").catch(() => undefined);
          await page.waitForTimeout(350);
          process.stdout.write(`[section-3-elementor-3:restore:${stepKey}] reverted left-panel Title input\n`);
        }
      } catch { /* ignore */ }
    }
    const saved = typedOriginalByPage.get(page);
    if (saved !== undefined) {
      typedOriginalByPage.delete(page);
      const frame = await editorFrame(page);
      if (frame) {
        const loc = frame.locator("h1, h2, h3, .elementor-heading-title, [data-e-type*='heading']");
        const heading = saved.index >= 0 ? loc.nth(saved.index) : loc.first();
        await heading.click({ timeout: 5000 }).catch(() => undefined);
        await page.keyboard.press("ControlOrMeta+a").catch(() => undefined);
        await page.keyboard.type(saved.text, { delay: 10 }).catch(() => undefined);
        await page.waitForTimeout(250);
        let restored = await heading.innerText().catch(() => "");
        const cleanSaved = saved.text.replace(/\u200b/g, "").trim();
        if (restored.replace(/\u200b/g, "").trim() !== cleanSaved) {
          await heading.fill(saved.text).catch(() => undefined);
          await page.waitForTimeout(200);
          restored = await heading.innerText().catch(() => restored);
        }
        const cleanRestored = restored.replace(/\u200b/g, "").trim();
        process.stdout.write(`[section-3-elementor-3:restore:${stepKey}] reverted contextual typing (${cleanRestored === cleanSaved ? "clean" : "UNVERIFIED"}) \n`);
      }
    }
    await page.keyboard.press("Escape").catch(() => undefined);
    await page.waitForTimeout(150);
    if (stepKey === "confirm-change") {
      lastAppliedHeadlineByPage.delete(page);
      await resetEditorWorkspace(page, { tag: "el3:restore:final" });
    }
  } catch {
    // Non-fatal.
  }
}

export interface El3AnnotationResult {
  count: number;
  labels: string[];
}

export async function annotateEl3Step(page: Page, stepKey: string): Promise<El3AnnotationResult> {
  const labels: Record<string, string> = {
    "select-heading": "Hero Headline",
    "edit-text": "Headline Text",
    "confirm-change": "Confirm Area",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-3-elementor-3: unknown step "${stepKey}"`);
  // 8.3 (confirm-change) instructs the reader to click any blank area of the canvas —
  // intentionally no red box or arrow, just a clean screenshot of the finished edit.
  if (stepKey === "confirm-change") {
    await page.evaluate(() => {
      const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
      for (let i = 0; i < existing.length; i++) existing[i].remove();
    }).catch(() => undefined);
    return { count: 0, labels: [label] };
  }
  // For 8.2 (edit-text), ALWAYS locate the exact heading containing the typed demo wording
  // first (covers Elementor Animated Headlines using <h3> / .elementor-headline where React
  // re-renders drop [data-el3hero='1'] — ERR-016).
  const headingSel = "h1, h2, h3, .elementor-heading-title, .elementor-headline, [data-e-type*='heading']";
  let box: { left: number; top: number; width: number; height: number } | null = null;
  if (stepKey === "edit-text") {
    const frame = await editorFrame(page);
    const savedApplied =
      (typedOriginalByPage.get(page) || panelTitleOriginalByPage.get(page))?.applied ||
      lastAppliedHeadlineByPage.get(page) ||
      "";
    if (frame && savedApplied) {
      const demoRect = await frame
        .evaluate(
          ({ wanted, sel }: { wanted: string; sel: string }) => {
            const els = document.querySelectorAll(sel);
            for (let i = 0; i < els.length; i++) {
              const h = els[i] as HTMLElement;
              if (h.closest("header, footer, .elementor-location-header, .elementor-location-footer")) continue;
              const st = window.getComputedStyle(h);
              if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) continue;
              if ((h.innerText || "").toLowerCase().indexOf(wanted.toLowerCase()) === -1) continue;
              const r = h.getBoundingClientRect();
              if (r.width >= 10 && r.height >= 10 && r.top >= -20 && r.top < window.innerHeight) {
                return { left: r.left, top: r.top, width: r.width, height: r.height };
              }
            }
            return null;
          },
          { wanted: savedApplied, sel: headingSel },
        )
        .catch(() => null);
      if (demoRect) {
        const off = await page
          .evaluate(() => {
            const f = document.querySelector("#elementor-preview-iframe") as HTMLElement | null;
            if (!f) return null;
            const r = f.getBoundingClientRect();
            return { left: r.left, top: r.top };
          })
          .catch(() => null);
        if (off) {
          box = {
            left: demoRect.left + off.left,
            top: demoRect.top + off.top,
            width: demoRect.width,
            height: demoRect.height,
          };
        }
      }
    }
  }
  // Prefer the exact hero heading tagged by pickHeroHeading ([data-el3hero='1']),
  // then fall back to largest visible heading including h3 / .elementor-headline.
  if (!box) {
    box = await largestFrameBox(page, headingSel);
  }
  if (!box) return { count: 0, labels: [] };
  const full = { left: box.left, top: box.top, width: box.width, height: box.height, right: box.left + box.width, bottom: box.top + box.height };
  await page.evaluate(
    ({ b }) => {
      const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
      for (let i = 0; i < existing.length; i++) existing[i].remove();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const boxEl = document.createElement("div");
      boxEl.className = "guidebook-annotation-box";
      boxEl.setAttribute(
        "style",
        "position:fixed;" +
          "top:" + Math.round(b.top - 2) + "px;" +
          "left:" + Math.round(b.left - 2) + "px;" +
          "width:" + Math.round(b.width + 4) + "px;" +
          "height:" + Math.round(b.height + 4) + "px;" +
          "border:2.5px solid #e11d48;border-radius:6px;" +
          "background-color:rgba(225, 29, 72, 0.08);" +
          "box-shadow:0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25);" +
          "pointer-events:none;z-index:999999;",
      );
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
    },
    { b: full },
  );
  return { count: 1, labels: [label] };
}

export async function captureEl3Screenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
  const attempts = [15000, 10000, 8000];
  for (let i = 0; i < attempts.length; i++) {
    try {
      return await page.screenshot({
        type: "png",
        fullPage: false,
        animations: "disabled",
        ...(mask && mask.length > 0 ? { mask, maskColor: "#64748b" } : {}),
        timeout: attempts[i],
      });
    } catch {
      await page.waitForTimeout(1000).catch(() => undefined);
    }
  }
  return null;
}

export interface El3RenderArgs {
  domain: string;
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

export function renderInlineTextSection(args: El3RenderArgs): string {
  const { steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 8. Edit Text Inline\n\n`;
  md += `Headlines edit right on the canvas — click, type, done. No panel needed.\n\n`;
  const keys = ["select-heading", "edit-text", "confirm-change"];
  for (let i = 0; i < keys.length; i++) {
    const step = byId.get(`el3-${keys[i]}`);
    const label = step?.step.labels?.join(" + ") || keys[i];
    md += `### 8.${i + 1} ${label}\n`;
    md += `${step?.step.instruction || ""}\n\n`;
    md += renderScreenshot(step, step?.step.title || label, `8.${i + 1}`) || missingNote;
  }
  return md;
}

export const el3Section: SectionModule = {
  id: "section-3-elementor-3",
  title: "Edit Text Inline",
  guideTitle: "8. Edit Text Inline",
  tocLine: `- [8. Edit Text Inline](#8-edit-text-inline)`,
  takes: [{ key: "steps", slot: "el3", match: (s) => isEl3Step(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderInlineTextSection({
      domain: ctx.domain,
      steps: taken.steps,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildEl3Steps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isEl3Step(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isEl3Step(s.step));
  },
};
