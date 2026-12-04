import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";
import { dismissBlockingModals } from "./editor-recovery";

/**
 * Section 6 Menus — appearance menu, current structure, locations, item
 * inspection, add/reorder pre-click, mobile/off-canvas, and the optional
 * ElementsKit mega-menu toggle (section-6-menus.ts).
 *
 * Every figure is pre-click: the box lands on the control the reader should
 * use next, or on the read-only region they should review. The scan never
 * adds, moves, removes, saves, or deletes a menu item. Opening an item's
 * settings and switching to Manage Locations are read-only UI states and are
 * returned to normal afterwards.
 *
 * gx field check 2026-10-20 (WordPress 7.1.3, Astra, ElementsKit):
 * - Appearance → Menus is `#menu-appearance .wp-submenu a[href="nav-menus.php"]`.
 * - The menu list is `#menu-to-edit`; item arrows are `.item-edit`.
 * - A menu item's expandable settings panel is `.menu-item-settings`.
 * - The Pages accordion is `#add-post-type-page`; Add to Menu is
 *   `#submit-posttype-page`.
 * - Manage Locations is `a[href*="action=locations"]`; the table is
 *   `#menu-locations-table` and includes an Off-Canvas row on this theme.
 * - ElementsKit's toggle is `#elementskit-menu-metabox-input-is-enabled` and
 *   must only appear when the plugin is actually present.
 */

export const MENUS_SECTION_TITLE = "17. Menus";

const MENUS_STEPS = [
  "open",
  "structure",
  "locations-tab",
  "locations",
  "offcanvas",
  "item-edit",
  "item-settings",
  "add",
  "reorder",
  "mega",
] as const;

type MenusStepKey = (typeof MENUS_STEPS)[number];

interface MenusStepMeta {
  key: MenusStepKey;
  title: string;
  heading: string;
  instruction: string;
  selector: string;
  label: string;
  callout: string;
  urlPath?: string;
  prepareBeforeAnalysis?: boolean;
  requiresElementsKit?: boolean;
}

const MENUS_STEP_META: MenusStepMeta[] = [
  {
    key: "open",
    title: "Appearance Menus Link",
    heading: "Open Appearance → Menus",
    instruction:
      "In the left admin menu, open Appearance and click Menus [Menus] to edit the links visitors use to move around the site.",
    selector: '#menu-appearance .wp-submenu a[href="nav-menus.php"]',
    label: "Menus",
    callout:
      "One menu can feed several places: the header, the mobile menu, the account menu, and the footer. Changing it changes every place that uses it.",
  },
  {
    key: "structure",
    title: "Current Menu Structure",
    heading: "Review the Menu Structure",
    instruction:
      "The Menu structure list shows every link in the current menu, in the order visitors see it. Each row also shows whether the link is a page, post, category, or custom link.",
    selector: "#menu-to-edit",
    label: "Menu Structure",
    callout:
      "The top row is the first link in the menu. Opening an item is safe; Save Menu is not. Do not drag a row until you intend to change the live order.",
  },
  {
    key: "locations-tab",
    title: "Manage Locations Tab",
    heading: "Open Manage Locations",
    instruction:
      "Click Manage Locations [Manage Locations] to see which menu is assigned to each place in the theme, such as the header, mobile menu, account menu, and footer.",
    selector: '.nav-tab-wrapper a[href*="action=locations"]',
    label: "Manage Locations",
    callout:
      "Manage Locations changes where a menu appears, not what is inside it. Check the assignment before adding links to the wrong menu.",
  },
  {
    key: "locations",
    title: "Assigned Menu Locations",
    heading: "Review the Assigned Locations",
    instruction:
      "Review each Menu Location and its Assigned Menu. If your theme lists an Off-Canvas or Mobile Menu, that is the menu visitors open on a phone; the Footer Menu appears at the bottom of every page.",
    selector: "#menu-locations-table",
    label: "Menu Locations",
    callout:
      "Each row is a place in the theme. The Assigned Menu column shows which menu currently fills that place; changing it affects every page at once.",
    urlPath: "nav-menus.php?action=locations",
  },
  {
    key: "offcanvas",
    title: "Off-Canvas Menu",
    heading: "Check the Off-Canvas Menu",
    instruction:
      "The Off-Canvas Menu is the menu visitors open on a phone or narrow window. Check that the intended menu is assigned to it; do not change the assignment unless you have been asked to.",
    selector: "#locations-mobile_menu",
    label: "Off-Canvas Menu",
    callout:
      "This is the mobile menu on this theme. After a menu change, open the site on a phone and confirm the same links appear in the Off-Canvas Menu.",
    urlPath: "nav-menus.php?action=locations",
  },
  {
    key: "item-edit",
    title: "Menu Item Edit Arrow",
    heading: "Inspect a Menu Item",
    instruction:
      "Click the arrow at the right of a menu item [Edit Menu Item] to open its settings. Do not drag the row when you only want to inspect it.",
    selector: "#menu-to-edit > li .item-edit",
    label: "Edit Menu Item",
    callout:
      "The arrow opens the item's settings only. It does not save, move, or delete anything until you press Save Menu.",
  },
  {
    key: "item-settings",
    title: "Menu Item Settings",
    heading: "Read the Menu Item Settings",
    instruction:
      "In Menu Item Settings, check the Navigation Label and URL. Change only the label if you have been asked to; use Cancel to close without saving. Remove takes the item out of this menu, not out of the site.",
    selector: "#menu-to-edit > li .menu-item-settings",
    label: "Menu Item Settings",
    callout:
      "Navigation Label is the text visitors see. URL is the destination. Remove and Save Menu are red-list controls; do not press them just to look around.",
    prepareBeforeAnalysis: true,
  },
  {
    key: "add",
    title: "Add to Menu",
    heading: "Add a Menu Item",
    instruction:
      "Open Pages in Add menu items, tick the page you want, then click Add to Menu [Add to Menu]. The new item is added at the bottom of the list until you move it.",
    selector: "#submit-posttype-page",
    label: "Add to Menu",
    callout:
      "Adding an item does not publish it until you click Save Menu. Choose an existing page or a Custom Link; do not create a duplicate page just to make a menu link.",
  },
  {
    key: "reorder",
    title: "Reorder Menu Items",
    heading: "Reorder Menu Items",
    instruction:
      "Drag a row by its handle [Menu Item Handle] to change its order, or open the item and use Move Down one. The top row is the first link visitors see.",
    selector: "#menu-to-edit > li .menu-item-handle",
    label: "Menu Item Handle",
    callout:
      "Drag to reorder, then click Save Menu. Never drag one item on top of another unless you intend to create a dropdown child item.",
  },
  {
    key: "mega",
    title: "ElementsKit Mega Menu",
    heading: "ElementsKit Mega Menu",
    instruction:
      "This site also has ElementsKit. Leave Enable this menu for Megamenu content [Mega Menu Toggle] off unless you have been trained; the mega menu also needs ElementsKit's header-footer module.",
    selector: "#elementskit-menu-metabox-input-is-enabled",
    label: "Mega Menu Toggle",
    callout:
      "Enabling the mega menu changes the header layout and depends on ElementsKit's header-footer module. Do not enable it without the developer.",
    requiresElementsKit: true,
  },
];

/** True only for this module's own steps; legacy nav-menus plans stay unowned. */
export function isMenusStep(step: PlanStep): boolean {
  return step.id.startsWith("menus-");
}

/** Capability gate: only offer the ElementsKit figure when the plugin is present. */
export function menusHasElementsKit(ctx: {
  detectedComponents?: string[];
  adminMenus?: Array<{ title: string; url: string; subItems?: Array<{ title: string; url: string }> }>;
}): boolean {
  const menuText = (ctx.adminMenus || [])
    .map((menu) => `${menu.title} ${menu.url} ${(menu.subItems || []).map((sub) => `${sub.title} ${sub.url}`).join(" ")}`)
    .join(" ");
  return /elementskit/i.test(`${menuText} ${(ctx.detectedComponents || []).join(" ")}`);
}

export function menuStepKeys(hasElementsKit: boolean): MenusStepKey[] {
  return MENUS_STEP_META.filter((meta) => !meta.requiresElementsKit || hasElementsKit).map((meta) => meta.key);
}

export const buildMenusSteps = (
  startIndex: number,
  hasElementsKit = false,
): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps = MENUS_STEP_META
    .filter((meta) => !meta.requiresElementsKit || hasElementsKit)
    .map((meta) => {
      const step: PlanStep = {
        id: `menus-${meta.key}`,
        stepNumber: i++,
        sectionTitle: MENUS_SECTION_TITLE,
        title: meta.title,
        instruction: meta.instruction,
        urlPath: meta.urlPath || "nav-menus.php",
        // Pre-click figures share one admin screen. "click" marks them exempt
        // from the scan's one-screen-per-signature dedupe (as media/blog do);
        // without targetSelector the runner only navigates and prepares.
        action: "click",
        highlightSelectors: [meta.selector],
        labels: [meta.label],
        figureCaption: `Figure ${i} — ${meta.title}`,
        calloutNote: meta.callout,
        preferPlanHighlights: true,
        ...(meta.prepareBeforeAnalysis ? { prepareBeforeAnalysis: true } : {}),
      };
      // Keep the caption number aligned with the step number after i++.
      step.figureCaption = `Figure ${step.stepNumber} — ${meta.title}`;
      return step;
    });
  return { steps, nextIndex: i };
};

const menusDialogPages = new WeakSet<Page>();

function ensureMenusDialogHandler(page: Page): void {
  if (menusDialogPages.has(page)) return;
  menusDialogPages.add(page);
  page.on("dialog", async (dialog) => {
    if (dialog.type() === "beforeunload") {
      await dialog.accept().catch(() => undefined);
    } else {
      await dialog.dismiss().catch(() => undefined);
    }
  });
}

async function parkMenusMouse(page: Page): Promise<void> {
  await page.mouse.move(720, 500).catch(() => undefined);
  await page.waitForTimeout(250);
}

function adminBase(page: Page): string {
  try {
    return `${new URL(page.url()).origin}/wp-admin/`;
  } catch {
    return "/wp-admin/";
  }
}

function isLocationsUrl(url: string): boolean {
  return /\/wp-admin\/nav-menus\.php\?(?:[^#]*&)?action=locations(?:[&#]|$)/.test(url);
}

function isEditMenusUrl(url: string): boolean {
  return /\/wp-admin\/nav-menus\.php(?:[?#]|$)/.test(url) && !isLocationsUrl(url);
}

async function clearMenusTargets(page: Page): Promise<void> {
  await page.evaluate(() => {
    const stale = document.querySelectorAll("[data-menus-target]");
    for (let i = 0; i < stale.length; i++) stale[i].removeAttribute("data-menus-target");
  }).catch(() => undefined);
}

async function clearMenusAnnotations(page: Page): Promise<void> {
  await page.evaluate(() => {
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();
  }).catch(() => undefined);
}

async function ensureAdminMenuUnfolded(page: Page): Promise<void> {
  const folded = await page.evaluate(() => document.body.classList.contains("folded")).catch(() => false);
  if (!folded) return;
  const collapse = page.locator("#collapse-menu").first();
  if (await collapse.isVisible().catch(() => false)) {
    await collapse.click({ timeout: 4000 }).catch(() => undefined);
    await page.waitForTimeout(400);
  }
}

export async function waitForMenusStable(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const bar = document.querySelector("#wpadminbar");
    const menu = document.querySelector("#adminmenu");
    if (!bar || !menu) return false;
    return Boolean(
      document.querySelector("#menu-to-edit, #menu-locations-table, .nav-tab-wrapper"),
    );
  }, { timeout: 25000 }).catch(() => undefined);
  await page.waitForTimeout(700);
}

async function goEditMenus(page: Page): Promise<boolean> {
  if (!isEditMenusUrl(page.url())) {
    await page.goto(new URL("nav-menus.php", adminBase(page)).toString(), {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    }).catch(() => undefined);
  }
  await waitForMenusStable(page);
  await cleanMenusChrome(page);
  const ok = (await page.locator("#menu-to-edit").count().catch(() => 0)) > 0;
  if (!ok) process.stdout.write("[section-6-menus] Edit Menus screen did not expose #menu-to-edit\n");
  return ok;
}

async function goLocations(page: Page): Promise<boolean> {
  if (!isLocationsUrl(page.url())) {
    await page.goto(new URL("nav-menus.php?action=locations", adminBase(page)).toString(), {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    }).catch(() => undefined);
  }
  await waitForMenusStable(page);
  await cleanMenusChrome(page);
  const ok = (await page.locator("#menu-locations-table").count().catch(() => 0)) > 0;
  if (!ok) process.stdout.write("[section-6-menus] Manage Locations screen did not expose #menu-locations-table\n");
  return ok;
}

const MENUS_CAPTURE_STYLE_ID = "guidebook-menus-capture-style";

/**
 * Hide only page-level notices, never in-panel warnings or real errors.
 *
 * earthenchem field check 2026-10-21: Hide My Site, ElementsKit Lite, and
 * Astra notices added 367px above the Menus screen. #menu-to-edit started at
 * y=908 and the sticky #nav-menu-footer (y=940) covered most of it. The same
 * notices also pushed Add to Menu and the item settings panel below the fold.
 * Suppressing just direct children of .wrap/#wpbody-content leaves the
 * ElementsKit mega-menu warning visible where it belongs.
 */
async function cleanMenusChrome(page: Page): Promise<void> {
  await page.evaluate((styleId: string) => {
    const existing = document.getElementById(styleId);
    if (existing) existing.remove();
    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = [
      ".wrap > .notice:not(.notice-error):not(.error),",
      ".wrap > .updated:not(.notice-error):not(.error),",
      "#wpbody-content > .notice:not(.notice-error):not(.error),",
      "#wpbody-content > .updated:not(.notice-error):not(.error) {",
      "  display: none !important;",
      "}",
    ].join("\n");
    document.head.appendChild(style);

    const controls = document.querySelectorAll("a, button");
    for (let i = 0; i < controls.length; i++) {
      const el = controls[i] as HTMLElement;
      const text = (el.innerText || "").replace(/\s+/g, " ").trim();
      if (text === "Manage with Live Preview") el.style.display = "none";
    }
  }, MENUS_CAPTURE_STYLE_ID).catch(() => undefined);
  await page.waitForTimeout(250);
}

async function restoreMenusChrome(page: Page): Promise<void> {
  await page.evaluate((styleId: string) => {
    const style = document.getElementById(styleId);
    if (style) style.remove();
  }, MENUS_CAPTURE_STYLE_ID).catch(() => undefined);
}

/**
 * Keep the target out from under the 32px admin bar and the sticky
 * #nav-menu-footer. The footer is 60px tall on both gx and earthenchem.
 * A target taller than the available window is aligned to the top; the
 * annotator then fails loud instead of drawing a clipped box.
 */
async function scrollMenusTargetIntoView(page: Page, stepKey: string): Promise<void> {
  await page.evaluate(({ key, topClearance, footerClearance }: { key: string; topClearance: number; footerClearance: number }) => {
    const el = document.querySelector(`[data-menus-target="${key}"]`) as HTMLElement | null;
    if (!el) return;
    const footer = document.querySelector("#nav-menu-footer") as HTMLElement | null;
    const footerRect = footer?.getBoundingClientRect();
    const footerTop = footerRect && footerRect.height > 0
      ? Math.min(window.innerHeight, footerRect.top)
      : window.innerHeight;
    const bottomBoundary = footerTop - footerClearance;
    const topBoundary = topClearance;
    const available = bottomBoundary - topBoundary;
    if (available < 80) return;
    const r = el.getBoundingClientRect();
    let delta = 0;
    if (r.height <= available) {
      if (r.top < topBoundary) delta = r.top - topBoundary;
      else if (r.bottom > bottomBoundary) delta = r.bottom - bottomBoundary;
    } else {
      delta = r.top - topBoundary;
    }
    if (Math.abs(delta) > 2) {
      window.scrollTo(0, Math.max(0, window.scrollY + delta));
    }
  }, { key: stepKey, topClearance: 72, footerClearance: 16 }).catch(() => undefined);
  await page.waitForTimeout(350);
}

async function tagMenusTarget(
  page: Page,
  selector: string,
  key: string,
  exactText?: string,
): Promise<boolean> {
  return page.evaluate(({ sel, tag, exact }: { sel: string; tag: string; exact?: string }) => {
    const els = document.querySelectorAll(sel);
    for (let i = 0; i < els.length; i++) {
      const el = els[i] as HTMLElement;
      const text = (el.innerText || "").replace(/\s+/g, " ").trim();
      if (exact && text.toLowerCase() !== exact.toLowerCase()) continue;
      const cs = window.getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      el.setAttribute("data-menus-target", tag);
      return true;
    }
    return false;
  }, { sel: selector, tag: key, exact: exactText }).catch(() => false);
}

async function tagFirstRowPart(page: Page, selector: string, key: string): Promise<boolean> {
  return page.evaluate(({ sel, tag }: { sel: string; tag: string }) => {
    const row = document.querySelector("#menu-to-edit > li") as HTMLElement | null;
    if (!row) return false;
    const el = row.querySelector(sel) as HTMLElement | null;
    if (!el) return false;
    const cs = window.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    el.setAttribute("data-menus-target", tag);
    return true;
  }, { sel: selector, tag: key }).catch(() => false);
}

async function tagOffCanvasRow(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const table = document.querySelector("#menu-locations-table");
    if (!table) return false;
    const rows = table.querySelectorAll("tbody tr");
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] as HTMLElement;
      const select = row.querySelector("select") as HTMLSelectElement | null;
      if (!select) continue;
      const text = (row.innerText || "").replace(/\s+/g, " ").trim();
      if (!/off-canvas|mobile/i.test(text) && !/mobile|off.?canvas/i.test(select.id)) continue;
      const r = row.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      row.setAttribute("data-menus-target", "offcanvas");
      return true;
    }
    return false;
  }).catch(() => false);
}

async function ensureFirstItemCollapsed(page: Page): Promise<void> {
  const active = page.locator("#menu-to-edit > li.menu-item-edit-active").first();
  if (!(await active.count().catch(() => 0))) return;
  const arrow = active.locator(".item-edit").first();
  if (await arrow.isVisible().catch(() => false)) {
    await arrow.click({ timeout: 5000 }).catch(() => undefined);
    await page.waitForTimeout(400);
  }
}

async function ensureFirstItemOpen(page: Page): Promise<boolean> {
  const row = page.locator("#menu-to-edit > li").first();
  if (!(await row.count().catch(() => 0))) {
    process.stdout.write("[section-6-menus] no menu items found; cannot open item settings\n");
    return false;
  }
  const active = await row.evaluate((el) => el.classList.contains("menu-item-edit-active")).catch(() => false);
  if (!active) {
    const arrow = row.locator(".item-edit").first();
    if (await arrow.isVisible().catch(() => false)) {
      await arrow.click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(500);
    }
  }
  const settings = row.locator(".menu-item-settings").first();
  const visible = await settings.isVisible().catch(() => false);
  if (!visible) process.stdout.write("[section-6-menus] item settings did not open\n");
  return visible;
}

async function ensurePagesAccordionOpen(page: Page): Promise<boolean> {
  const section = page.locator("#add-post-type-page").first();
  if (!(await section.count().catch(() => 0))) {
    process.stdout.write("[section-6-menus] Pages accordion not found in Add menu items\n");
    return false;
  }
  const open = await section.evaluate((el) => el.classList.contains("open")).catch(() => false);
  if (!open) {
    const title = section.locator(".accordion-section-title").first();
    if (await title.isVisible().catch(() => false)) {
      await title.click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(500);
    }
  }
  const button = page.locator("#submit-posttype-page").first();
  const visible = await button.isVisible().catch(() => false);
  if (!visible) process.stdout.write("[section-6-menus] Add to Menu button is not visible\n");
  return visible;
}

export async function prepareMenusStep(page: Page, stepKey: string): Promise<void> {
  ensureMenusDialogHandler(page);
  await waitForMenusStable(page);
  await parkMenusMouse(page);
  await clearMenusTargets(page);

  if (!MENUS_STEPS.includes(stepKey as MenusStepKey)) {
    throw new Error(`section-6-menus: unknown step "${stepKey}"`);
  }
  await dismissBlockingModals(page, `menus:${stepKey}`);
  await cleanMenusChrome(page);
  // Every figure starts from the same natural top-of-screen state. A previous
  // item-settings step can leave an 18px scroll; reset it before tagging.
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => undefined);

  if (stepKey === "open") {
    await goEditMenus(page);
    await ensureAdminMenuUnfolded(page);
    let tagged = await tagMenusTarget(page, '#menu-appearance .wp-submenu a[href="nav-menus.php"]', stepKey);
    if (!tagged) tagged = await tagMenusTarget(page, "#menu-appearance > a", stepKey);
    if (!tagged) process.stdout.write(`[section-6-menus:prepare:${stepKey}] Menu submenu link not found\n`);
    await scrollMenusTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "structure") {
    if (!(await goEditMenus(page))) return;
    await ensureFirstItemCollapsed(page);
    const tagged = await tagMenusTarget(page, "#menu-to-edit", stepKey);
    if (!tagged) process.stdout.write(`[section-6-menus:prepare:${stepKey}] Menu structure list not found\n`);
    await scrollMenusTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "locations-tab") {
    if (!(await goEditMenus(page))) return;
    await ensureFirstItemCollapsed(page);
    const tagged = await tagMenusTarget(page, '.nav-tab-wrapper a[href*="action=locations"]', stepKey);
    if (!tagged) process.stdout.write(`[section-6-menus:prepare:${stepKey}] Manage Locations tab not found\n`);
    await scrollMenusTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "locations") {
    if (!(await goLocations(page))) return;
    const tagged = await tagMenusTarget(page, "#menu-locations-table", stepKey);
    if (!tagged) process.stdout.write(`[section-6-menus:prepare:${stepKey}] Menu locations table not found\n`);
    await scrollMenusTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "offcanvas") {
    if (!(await goLocations(page))) return;
    const tagged = await tagOffCanvasRow(page);
    if (!tagged) process.stdout.write(`[section-6-menus:prepare:${stepKey}] Off-Canvas or mobile menu row not found\n`);
    await scrollMenusTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "item-edit") {
    if (!(await goEditMenus(page))) return;
    await ensureFirstItemCollapsed(page);
    const tagged = await tagFirstRowPart(page, ".item-edit", stepKey);
    if (!tagged) process.stdout.write(`[section-6-menus:prepare:${stepKey}] Menu item arrow not found\n`);
    await scrollMenusTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "item-settings") {
    if (!(await goEditMenus(page))) return;
    const ready = await ensureFirstItemOpen(page);
    if (!ready) return;
    const tagged = await tagFirstRowPart(page, ".menu-item-settings", stepKey);
    if (!tagged) process.stdout.write(`[section-6-menus:prepare:${stepKey}] Menu item settings panel not found\n`);
    await scrollMenusTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "add") {
    if (!(await goEditMenus(page))) return;
    await ensureFirstItemCollapsed(page);
    const ready = await ensurePagesAccordionOpen(page);
    if (!ready) return;
    const tagged = await tagMenusTarget(page, "#submit-posttype-page", stepKey);
    if (!tagged) process.stdout.write(`[section-6-menus:prepare:${stepKey}] Add to Menu button not found\n`);
    await scrollMenusTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "reorder") {
    if (!(await goEditMenus(page))) return;
    await ensureFirstItemCollapsed(page);
    const tagged = await tagFirstRowPart(page, ".menu-item-handle", stepKey);
    if (!tagged) process.stdout.write(`[section-6-menus:prepare:${stepKey}] Menu item drag handle not found\n`);
    await scrollMenusTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "mega") {
    if (!(await goEditMenus(page))) return;
    await ensureFirstItemCollapsed(page);
    const tagged = await tagMenusTarget(page, "#elementskit-menu-metabox-input-is-enabled", stepKey);
    if (!tagged) process.stdout.write(`[section-6-menus:prepare:${stepKey}] ElementsKit mega-menu toggle not found\n`);
    await scrollMenusTargetIntoView(page, stepKey);
    return;
  }
}

export interface MenusAnnotationResult {
  count: number;
  labels: string[];
}

interface MenusBox {
  x: number;
  y: number;
  width: number;
  height: number;
  safeBottom: number;
  belowRoom: number;
}

async function menusMeasure(page: Page, stepKey: string): Promise<MenusBox | null> {
  return page.evaluate((key: string) => {
    const el = document.querySelector('[data-menus-target="' + key + '"]') as HTMLElement | null;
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

    const footer = document.querySelector("#nav-menu-footer") as HTMLElement | null;
    const footerRect = footer?.getBoundingClientRect();
    const footerTop = footerRect && footerRect.height > 0
      ? Math.min(window.innerHeight, footerRect.top)
      : window.innerHeight;
    let belowBoundary = footerTop;
    let sibling = el.nextElementSibling as HTMLElement | null;
    while (sibling) {
      const cs = window.getComputedStyle(sibling);
      const sr = sibling.getBoundingClientRect();
      if (
        cs.display !== "none" &&
        cs.visibility !== "hidden" &&
        sr.width > 1 &&
        sr.height > 1 &&
        sr.top >= r.bottom - 1
      ) {
        belowBoundary = Math.min(belowBoundary, sr.top);
        break;
      }
      sibling = sibling.nextElementSibling as HTMLElement | null;
    }

    return {
      x: r.x,
      y: r.y,
      width: r.width,
      height: r.height,
      safeBottom: footerTop - 2,
      belowRoom: Math.max(0, Math.round(belowBoundary - r.bottom)),
    };
  }, stepKey).catch(() => null);
}

type ArrowSide = "left" | "right" | "above" | "below";

/**
 * One red target box and one straight pointer. Narrow sidebar gaps use a
 * short pointer so the arrow never covers the Add menu items panel; the
 * ElementsKit checkbox gets its arrow from the blank row above it, not over
 * the plugin title or its explanatory notice.
 */
export async function annotateMenusStep(page: Page, stepKey: string): Promise<MenusAnnotationResult> {
  const labels: Record<string, string> = {
    open: "Menus",
    structure: "Menu Structure",
    "locations-tab": "Manage Locations",
    locations: "Menu Locations",
    offcanvas: "Off-Canvas Menu",
    "item-edit": "Edit Menu Item",
    "item-settings": "Menu Item Settings",
    add: "Add to Menu",
    reorder: "Menu Item Handle",
    mega: "Mega Menu Toggle",
  };
  const preferred: Record<string, ArrowSide> = {
    open: "right",
    structure: "below",
    "locations-tab": "right",
    locations: "right",
    offcanvas: "right",
    "item-edit": "right",
    "item-settings": "right",
    add: "right",
    reorder: "right",
    mega: "above",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-6-menus: unknown step "${stepKey}"`);
  await clearMenusAnnotations(page);
  await scrollMenusTargetIntoView(page, stepKey);
  const hit = await menusMeasure(page, stepKey);
  if (!hit) {
    if (stepKey === "offcanvas") {
      process.stdout.write(`[section-6-menus:annotate:${stepKey}] theme has no Off-Canvas/Mobile menu location; skipping cleanly\n`);
      return { count: 0, labels: ["__SKIP_NO_OFFCANVAS_MENU__"] };
    }
    if (stepKey === "mega") {
      process.stdout.write(`[section-6-menus:annotate:${stepKey}] ElementsKit mega-menu toggle not active on this site; skipping cleanly\n`);
      return { count: 0, labels: ["__SKIP_NO_MEGA_MENU__"] };
    }
    process.stdout.write(`[section-6-menus:annotate:${stepKey}] target stamp missing or hidden\n`);
    return { count: 0, labels: [] };
  }
  const vp = page.viewportSize();
  const vw = vp?.width ?? 1440;
  const vh = vp?.height ?? 1000;
  const allowTallClamp = stepKey === "structure" || stepKey === "locations" || stepKey === "item-settings";
  const clampedTop = Math.max(36, hit.y - 2);
  const clampedBottom = Math.min(hit.safeBottom, hit.y + hit.height + 2);
  if (allowTallClamp) {
    if (hit.x < 0 || hit.x + hit.width > vw || clampedBottom - clampedTop < 60) {
      process.stdout.write(
        `[section-6-menus:annotate:${stepKey}] tall target unusable after clamp ` +
        `(x=${Math.round(hit.x)}, top=${Math.round(clampedTop)}, bottom=${Math.round(clampedBottom)})\n`,
      );
      return { count: 0, labels: [] };
    }
  } else if (
    hit.x < 0 ||
    hit.y < 32 ||
    hit.x + hit.width > vw ||
    hit.y + hit.height > hit.safeBottom
  ) {
    process.stdout.write(
      `[section-6-menus:annotate:${stepKey}] target clipped after scroll ` +
      `(x=${Math.round(hit.x)}, y=${Math.round(hit.y)}, ` +
      `right=${Math.round(hit.x + hit.width)}, bottom=${Math.round(hit.y + hit.height)}, ` +
      `safeBottom=${Math.round(hit.safeBottom)})\n`,
    );
    return { count: 0, labels: [] };
  }

  const boxLeft = Math.max(0, hit.x - 2);
  const boxTop = allowTallClamp ? clampedTop : Math.max(0, hit.y - 2);
  const boxRight = Math.min(vw, hit.x + hit.width + 2);
  const boxBottom = allowTallClamp ? clampedBottom : Math.min(vh, hit.y + hit.height + 2);
  const full = { left: boxLeft, top: boxTop, width: boxRight - boxLeft, height: boxBottom - boxTop };

  const gap = 6;
  // The structure list has a 22px gap before the second Bulk Select on both
  // gx and earthenchem. Keep the below pointer, but use a short right pointer
  // if another site leaves less than 20px below.
  const shortHorizontal = stepKey === "open" ? 18 : stepKey === "add" ? 34 : stepKey === "structure" ? 18 : 60;
  const horizontalH = 24;
  const verticalW = 24;
  // The structure list has a 22px gap before the second Bulk Select row.
  // A 16px arrow plus a 4px gap fits without touching that control.
  const verticalH = stepKey === "structure" ? 16 : 20;
  const belowGap = stepKey === "structure" ? 4 : gap;
  const canRight = vw - boxRight >= shortHorizontal + gap + 4;
  const canLeft = boxLeft >= shortHorizontal + gap + 4;
  const canBelow = stepKey === "structure"
    ? hit.belowRoom >= 20
    : hit.safeBottom - boxBottom >= verticalH + gap + 4;
  const canAbove = boxTop >= verticalH + gap + 4;
  const fallback: ArrowSide[] = ["right", "left", "below", "above"];
  const order = [preferred[stepKey], ...fallback.filter((s) => s !== preferred[stepKey])];
  let side: ArrowSide = preferred[stepKey];
  for (const candidate of order) {
    if (candidate === "right" && canRight) { side = candidate; break; }
    if (candidate === "left" && canLeft) { side = candidate; break; }
    if (candidate === "below" && canBelow) { side = candidate; break; }
    if (candidate === "above" && canAbove) { side = candidate; break; }
  }

  const aw = side === "left" || side === "right" ? shortHorizontal : verticalW;
  const ah = side === "left" || side === "right" ? horizontalH : verticalH;
  const centerX = (boxLeft + boxRight) / 2;
  const centerY = (boxTop + boxBottom) / 2;
  let ax = 0;
  let ay = 0;
  if (side === "right") {
    ax = boxRight + gap;
    ay = centerY - ah / 2;
  } else if (side === "left") {
    ax = boxLeft - gap - aw;
    ay = centerY - ah / 2;
  } else if (side === "above") {
    ax = centerX - aw / 2;
    ay = boxTop - gap - ah;
  } else {
    ax = centerX - aw / 2;
    ay = boxBottom + belowGap;
  }
  ax = Math.max(4, Math.min(ax, vw - aw - 4));
  ay = Math.max(4, Math.min(ay, vh - ah - 4));

  await page.evaluate(({ b, a, dir }: { b: { left: number; top: number; width: number; height: number }; a: { x: number; y: number; w: number; h: number }; dir: string }) => {
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();
    const boxEl = document.createElement("div");
    boxEl.className = "guidebook-annotation-box";
    boxEl.setAttribute("style", "position:fixed;box-sizing:border-box;top:" + Math.round(b.top) + "px;left:" + Math.round(b.left) + "px;width:" + Math.round(b.width) + "px;height:" + Math.round(b.height) + "px;border:2.5px solid #e11d48;border-radius:6px;background-color:rgba(225, 29, 72, 0.08);box-shadow:0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25);pointer-events:none;z-index:999999;");
    document.body.appendChild(boxEl);

    const ac = "#e11d48";
    const open = '<svg xmlns="http://www.w3.org/2000/svg" class="guidebook-annotation-badge" style="position:fixed;overflow:visible;pointer-events:none;z-index:1000000;';
    const close = "</svg>";
    const aw = Math.round(a.w);
    const ah = Math.round(a.h);
    const cx = aw / 2;
    const cy = ah / 2;
    const neck = Math.max(8, Math.min(aw - 4, 16));
    let arrow = "";
    if (dir === "right") {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + (aw - 2) + '" y1="' + cy + '" x2="' + neck + '" y2="' + cy + '" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + (aw - 2) + '" y1="' + cy + '" x2="' + neck + '" y2="' + cy + '" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M2,' + cy + ' L' + neck + ',' + (cy - 7) + ' L' + neck + ',' + (cy + 7) + ' Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else if (dir === "left") {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="2" y1="' + cy + '" x2="' + neck + '" y2="' + cy + '" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="2" y1="' + cy + '" x2="' + neck + '" y2="' + cy + '" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M' + (aw - 2) + ',' + cy + ' L' + neck + ',' + (cy - 7) + ' L' + neck + ',' + (cy + 7) + ' Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else if (dir === "above") {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + cx + '" y1="2" x2="' + cx + '" y2="10" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + cx + '" y1="2" x2="' + cx + '" y2="10" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M' + cx + ',' + (ah - 2) + ' L' + (cx - 7) + ',10 L' + (cx + 7) + ',10 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + cx + '" y1="' + (ah - 2) + '" x2="' + cx + '" y2="10" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + cx + '" y1="' + (ah - 2) + '" x2="' + cx + '" y2="10" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M' + cx + ',2 L' + (cx - 7) + ',10 L' + (cx + 7) + ',10 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    }
    if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
  }, { b: full, a: { x: ax, y: ay, w: aw, h: ah }, dir: side });

  return { count: 1, labels: [label] };
}

/** Mask the client login in the admin bar. Menu data contains no PII, but
 * email inputs are masked as a safety net for plugin-added fields. */
export async function captureMenusScreenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
  const masks: Locator[] = [...(mask ?? [])];
  const account = page.locator("#wp-admin-bar-my-account");
  if (await account.count().catch(() => 0)) masks.push(account);
  const emailInputs = page.locator('input[type="email"], [data-email]');
  if (await emailInputs.count().catch(() => 0)) masks.push(emailInputs);

  const attempts = [15000, 10000, 8000];
  for (let i = 0; i < attempts.length; i++) {
    try {
      return await page.screenshot({
        type: "png",
        fullPage: false,
        animations: "disabled",
        ...(masks.length > 0 ? { mask: masks, maskColor: "#64748b" } : {}),
        timeout: attempts[i],
      });
    } catch {
      await page.waitForTimeout(1000).catch(() => undefined);
    }
  }
  return null;
}

/** Clear marks and close any item settings panel. No menu change is reverted
 * because none was made; nothing was added, moved, removed, saved, or deleted. */
export async function restoreMenusStep(page: Page, stepKey: string): Promise<void> {
  await clearMenusTargets(page);
  await clearMenusAnnotations(page);
  await restoreMenusChrome(page);
  await parkMenusMouse(page);
  if (stepKey === "item-settings") {
    await ensureFirstItemCollapsed(page);
    process.stdout.write("[section-6-menus:restore:item-settings] closed item settings preview; no menu change saved\n");
  }
}

export const MENUS_LOCATION_KEYS = new Set<MenusStepKey>(["locations-tab", "locations", "offcanvas"]);

export interface MenusRenderArgs {
  steps: ExecutedStep[];
  hasElementsKit: boolean;
  omitLocations?: boolean;
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

export function renderMenusSection(args: MenusRenderArgs): string {
  const { steps, hasElementsKit, omitLocations = false, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  const keys = menuStepKeys(hasElementsKit).filter((key) => !omitLocations || !MENUS_LOCATION_KEYS.has(key));
  let md = `## 17. Menus\n\n`;
  md += `WordPress basics: a menu is a list of links, not a copy of your pages. The header, mobile menu, account menu, and footer can each use the same menu or a different one. Editing a menu changes navigation; it does not edit the page or post the link points to.\n\n`;
  md += `> Menu changes are not saved until you click Save Menu. Add, move, or remove one item at a time and check the menu location before saving.\n\n`;
  md += `**What a menu is.** A menu is an ordered list of links. A page or post is the destination. Changing a menu label does not rename the page; removing a menu item does not delete the page. The same page can appear in more than one menu, and one menu can feed several locations.\n\n`;
  if (!omitLocations) {
    md += `**The two tabs.** **Edit Menus** controls the links and their order. **Manage Locations** controls which menu is assigned to each place in the theme. They save separately: **Save Menu** on Edit Menus, **Save Changes** on Manage Locations.\n\n`;
  }
  md += `**Before you change anything.** Decide which menu and which location you are changing. Write down the current label and order if the change is important. Menus have no revision history like pages, so one small, checked change is safer than a batch of guesses. If the screen shows a **Select a menu to edit** dropdown, choose the menu first and click **Select**; this chapter uses the menu that is already open.\n\n`;

  const hasLocationsShot = Boolean(byId.get("menus-locations")?.screenshotUrl);
  const hasReorderShot = Boolean(byId.get("menus-reorder")?.screenshotUrl);
  let subIdx = 1;
  for (let i = 0; i < keys.length; i++) {
    const meta = MENUS_STEP_META.find((item) => item.key === keys[i]);
    if (!meta) continue;
    const step = byId.get(`menus-${meta.key}`);
    if (
      meta.key === "offcanvas" &&
      (step?.notApplicable ||
        step?.step.labels?.includes("__SKIP_NO_OFFCANVAS_MENU__") ||
        ((!step || !step.screenshotUrl) && hasLocationsShot))
    ) {
      continue;
    }
    if (
      meta.key === "mega" &&
      (step?.notApplicable ||
        step?.step.labels?.includes("__SKIP_NO_MEGA_MENU__") ||
        ((!step || !step.screenshotUrl) && hasReorderShot))
    ) {
      continue;
    }
    const num = `17.${subIdx++}`;
    md += `### ${num} ${meta.heading}\n`;
    md += `${step?.step.instruction || meta.instruction}\n\n`;
    md += renderScreenshot(step, meta.title, num) || missingNote;
  }

  md += `**Before you save.** Review the menu structure, the item labels, and the locations one more time. **Save Menu** commits every change on the screen at once. If you only wanted to look, use **Cancel** inside the item settings or leave the screen without pressing Save Menu.\n\n`;
  md += `**A safe change, start to finish.**\n\n`;
  md += `1. Open **Appearance → Menus** and confirm the menu name and current structure.\n`;
  md += `2. Inspect the item you need. Use the arrow, not a drag, when you only want to read its settings.\n`;
  md += `3. Make one change: a label, a URL, an added page, or a new order. Do not mix several unrelated changes.\n`;
  md += `4. Click **Save Menu** once and wait for the confirmation notice.\n`;
  md += `5. If the menu should appear in a different place, open **Manage Locations**, change that assignment, and click **Save Changes**.\n`;
  md += `6. Open the live site in a private window. Check the header, the Off-Canvas or mobile menu, the account menu, and the footer.\n`;
  md += `7. Write down what changed and when, so the next editor knows why the menu looks different.\n\n`;
  md += `**The menu red list.** Do not touch **Delete Menu**, **Remove**, or **Save Menu** until you are sure of the change. **Delete Menu** deletes the whole menu and removes it from every location. **Remove** takes one item out of this menu; it does not delete the page. **Save Menu** cannot be undone with a simple back button, so make one small change at a time and check the live site.\n\n`;
  md += `**Do's and don'ts.**\n\n`;
  md += `- Do reuse an existing page or post for a menu link.\n`;
  md += `- Do keep labels short enough for a phone screen.\n`;
  md += `- Do save one change at a time and check the live site after each save.\n`;
  md += `- Do check the Off-Canvas menu on a real phone or a narrow browser window.\n`;
  md += `- Don't create a duplicate page just to get a menu link.\n`;
  md += `- Don't use **Delete Menu** to remove one link; open the item and use **Remove** instead.\n`;
  md += `- Don't bury a page by removing it from the menu and assume the page is gone.\n`;
  md += `- Don't change a location assignment on a hunch; confirm which menu the header or footer should use.\n`;
  if (hasElementsKit) {
    md += `- Don't enable the ElementsKit mega menu without the developer.\n`;
  }
  md += `- Don't edit theme files or plugin code from the WordPress admin.\n\n`;
  md += `**If something looks wrong.** Use this order: check the menu structure, check the item URL, check the location assignment, then check the cache. If a label change does not appear, clear the cache and open the site in a private window. If a menu is missing from the header or footer, confirm its assignment in **Manage Locations** before rebuilding anything. If you clicked **Remove** by mistake and have not saved, reload the tab and discard the unsaved change. If the wrong change was saved, ask for help; menus do not keep a revision history. Do not keep saving repeatedly while troubleshooting.\n\n`;
  md += `**Menus are not page content.** Change page text, images, and Media Library files in Pages or Media, not here. Change a menu label only when the wording on the live menu must change, and change a URL only when the destination is wrong. To hide a page, use the page's visibility settings or remove the menu item; do not rename the page to make it disappear.\n\n`;
  if (hasElementsKit) {
    md += `**ElementsKit mega menu.** This site uses ElementsKit for the header. The mega-menu toggle is a developer-level layout feature: leave it off unless you have been trained, and do not change ElementsKit's header-footer widgets from this screen.\n\n`;
  }
  md += `**After a change.** Click **Save Menu** once, then open the live site in a private window to preview the header, the mobile or Off-Canvas menu, and the footer. If the old menu still appears, purge the cache in your caching plugin, then update the page in the private window. If a location disappears or a link points to the wrong page, contact Shinjiru Technology support instead of rebuilding the menu from scratch.\n\n`;
  return md;
}

export const menusSection: SectionModule = {
  id: "section-6-menus",
  title: "Menus",
  guideTitle: "17. Menus",
  tocLine: `- [17. Menus](#17-menus)`,
  takes: [{ key: "steps", slot: "menus", match: (s) => isMenusStep(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderMenusSection({
      steps: taken.steps || [],
      hasElementsKit: menusHasElementsKit(ctx),
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  buildSteps(ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildMenusSteps(startIndex, menusHasElementsKit(ctx));
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isMenusStep(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isMenusStep(s.step));
  },
};

/** Client-safe Menus variant excluding theme Manage Locations / Off-Canvas screens. */
export const clientMenusSection: SectionModule = {
  ...menusSection,
  renderGuide: (ctx, taken) =>
    renderMenusSection({
      steps: taken.steps || [],
      hasElementsKit: menusHasElementsKit(ctx),
      omitLocations: true,
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  buildSteps(ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildMenusSteps(startIndex, menusHasElementsKit(ctx));
    const filtered = steps.filter(
      (step) => !MENUS_LOCATION_KEYS.has(step.id.replace(/^menus-/, "") as MenusStepKey),
    );
    return { steps: filtered, nextIndex: startIndex + filtered.length };
  },
};
