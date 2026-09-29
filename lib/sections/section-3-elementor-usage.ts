/**
 * Section 3 — Elementor usage (section-3-elementor-usage.ts).
 *
 * Single responsibility: demonstrate how to USE Elementor efficiently once
 * the editor is open. Nothing from section-3-entry.ts (Visit Site, live-site
 * button, Pages-row link) is repeated here.
 *
 * ALIGNED TO IMAGE 1 (gx.site post-24 editor, Elementor with top bar):
 * - Left Elements panel: Widgets/Components/Globals tabs, "Search Widget…"
 *   box, "Atomic Elements" group (Div block, Flexbox, Tabs, Heading, Image,
 *   Paragraph, SVG, Button, YouTube, Divider, Video), "Custom Widget" upsell.
 * - Top bar: logo menu, + add, history clock, Home document dropdown,
 *   Desktop/Tablet/Mobile device icons, Preview eye, green Publish button,
 *   purple settings arrow.
 * - Canvas: live homepage (hero headline, VIEW PRODUCTS button).
 * - Right: Structure Navigator panel open, listing Container rows.
 * Browser chrome (address bar, bookmarks) is the operator's browser, not WP.
 *
 * Design: one small, clearly named function per option. All share runUsageStep
 * for uniform error handling + logging. ELEMENTOR_OPTIONS is the single
 * catalog — to add an option, append one entry; groups render automatically.
 */

export enum ElementorPanel {
  TopBar = "Top Bar",
  WidgetPanel = "Widget / Elements Panel",
  InspectorTabs = "Content & Style Tabs",
  PageSettings = "Page Settings",
  Navigator = "Structure Navigator",
  History = "History & Revisions",
  Responsive = "Responsive Preview",
  Publishing = "Preview & Publish",
  Canvas = "Visual Canvas",
}

export interface EditableOption {
  /** Stable id, e.g. "widget-search". Never rename once captured. */
  id: string;
  /** Short label shown in guide tables and badges. */
  label: string;
  /** Logical group for rendering and progress. */
  panel: ElementorPanel;
  /** Playwright selectors, first match wins. */
  selectors: string[];
  /** What the control is. */
  whatItIs: string;
  /** When a non-technical user needs it. */
  whenToUse: string;
  /** Exact click path. */
  howTo: string[];
}

export interface UsageStepResult {
  optionId: string;
  label: string;
  found: boolean;
  /** Viewport box when found; null when absent. */
  box: { x: number; y: number; width: number; height: number } | null;
}

/** Minimal page surface — structural typing keeps Playwright optional. */
export interface UsagePage {
  locator(selector: string): {
    first(): {
      isVisible(): Promise<boolean>;
      boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null>;
    };
  };
}

function logUsage(step: string, message: string): void {
  process.stdout.write(`[elementor-usage:${step}] ${message}\n`);
}

/**
 * Uniform wrapper: every option function runs inside this so failures always
 * name the step. Returns found=false instead of throwing for absent controls.
 */
export async function runUsageStep<T>(
  step: string,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    logUsage(step, `FAILED: ${detail}`);
    throw new Error(`Elementor usage step "${step}" failed: ${detail}`);
  }
}

async function locateOption(page: UsagePage, option: EditableOption): Promise<UsageStepResult> {
  for (const selector of option.selectors) {
    try {
      const target = page.locator(selector).first();
      if (await target.isVisible()) {
        const box = await target.boundingBox();
        return { optionId: option.id, label: option.label, found: true, box };
      }
    } catch {
      // Try the next selector.
    }
  }
  return { optionId: option.id, label: option.label, found: false, box: null };
}

// ---------------------------------------------------------------------------
// Catalog: every editable option visible in Image 1, grouped by panel.
// Append-only: new options go at the end of their group.
// ---------------------------------------------------------------------------

export const ELEMENTOR_OPTIONS: EditableOption[] = [
  // Top bar (left cluster).
  {
    id: "topbar-menu",
    label: "Main Menu",
    panel: ElementorPanel.TopBar,
    selectors: ["[aria-label*='Menu' i]", "#elementor-panel-header-menu-button", "header button:has-text('Menu')"],
    whatItIs: "Elementor logo button opening the main menu (Site Settings, Theme Builder, exit to WordPress).",
    whenToUse: "Reach site-wide settings or leave the editor back to the dashboard.",
    howTo: ["Click the Elementor logo top-left.", "Pick Site Settings or Exit to Dashboard."],
  },
  {
    id: "topbar-add",
    label: "Add New (+)",
    panel: ElementorPanel.TopBar,
    selectors: ["button[aria-label*='Add' i]", "header button:has-text('+')"],
    whatItIs: "Plus button for inserting new content from the top bar.",
    whenToUse: "Start a new section without scrolling the canvas.",
    howTo: ["Click +.", "Choose the block type to insert."],
  },
  {
    id: "topbar-history",
    label: "History (Clock)",
    panel: ElementorPanel.TopBar,
    selectors: ["button[aria-label*='History' i]", "header [class*='history']"],
    whatItIs: "Clock icon opening actions history and saved revisions.",
    whenToUse: "Undo a mistake made minutes ago, or restore yesterday's version.",
    howTo: ["Click the clock icon.", "Pick an earlier action or revision to revert."],
  },
  {
    id: "document-switcher",
    label: "Document Switcher (Home)",
    panel: ElementorPanel.TopBar,
    selectors: ["button:has-text('Home')", "[aria-label*='Document' i]", "#elementor-panel-header-title"],
    whatItIs: "Dropdown showing the open page (Home) — switch documents without exiting.",
    whenToUse: "Jump to another page's editor from inside Elementor.",
    howTo: ["Click Home.", "Pick another page from the list."],
  },
  // Top bar (device preview).
  {
    id: "device-desktop",
    label: "Desktop Preview",
    panel: ElementorPanel.Responsive,
    selectors: ["button[aria-label*='Desktop' i]"],
    whatItIs: "Desktop-width canvas preview (default).",
    whenToUse: "Edit the full-width layout.",
    howTo: ["Click the monitor icon.", "Canvas returns to desktop width."],
  },
  {
    id: "device-tablet",
    label: "Tablet Preview",
    panel: ElementorPanel.Responsive,
    selectors: ["button[aria-label*='Tablet' i]"],
    whatItIs: "Tablet-width canvas preview.",
    whenToUse: "Check stacking and spacing on tablets before publishing.",
    howTo: ["Click the tablet icon.", "Fix any overlap, then return to desktop."],
  },
  {
    id: "device-mobile",
    label: "Mobile Preview",
    panel: ElementorPanel.Responsive,
    selectors: ["button[aria-label*='Mobile' i]"],
    whatItIs: "Phone-width canvas preview.",
    whenToUse: "Always before publishing — most visitors arrive on phones.",
    howTo: ["Click the phone icon.", "Verify text size and button reachability."],
  },
  // Top bar (right cluster).
  {
    id: "topbar-preview",
    label: "Preview Changes (Eye)",
    panel: ElementorPanel.TopBar,
    selectors: ["button[aria-label*='Preview' i]"],
    whatItIs: "Eye icon opening the unsaved draft in a new tab.",
    whenToUse: "Check edits look right before publishing.",
    howTo: ["Click the eye icon.", "Review the preview tab, then close it."],
  },
  {
    id: "publish-button",
    label: "Publish",
    panel: ElementorPanel.Publishing,
    selectors: ["button:has-text('Publish')", "#elementor-panel-saver-button-publish", "#elementor-panel-footer-saver-publish"],
    whatItIs: "Green button saving all edits live.",
    whenToUse: "Only after previewing on desktop and mobile.",
    howTo: ["Review changes.", "Click Publish.", "Verify the live page in an Incognito window."],
  },
  {
    id: "publish-settings",
    label: "Publish Settings (Arrow)",
    panel: ElementorPanel.Publishing,
    selectors: ["button[aria-label*='Publish settings' i]", "button[aria-label*='Save options' i]"],
    whatItIs: "Purple arrow beside Publish with extra save options (Save Draft, Save Template).",
    whenToUse: "Save work-in-progress without going live, or reuse the design as a template.",
    howTo: ["Click the purple arrow.", "Pick Save Draft or Save as Template."],
  },
  // Left Elements panel.
  {
    id: "panel-tabs",
    label: "Panel Tabs (Widgets/Components/Globals)",
    panel: ElementorPanel.WidgetPanel,
    selectors: [".elementor-panel-navigation-tab:has-text('Widgets')", "[role='tab']:has-text('Widgets')", "button:has-text('Components')"],
    whatItIs: "Three tabs switching the left panel between widgets, components, and global styles.",
    whenToUse: "Find prebuilt components or edit site-wide global colors/fonts.",
    howTo: ["Click Widgets, Components, or Globals.", "The panel content switches."],
  },
  {
    id: "widget-search",
    label: "Search Widget",
    panel: ElementorPanel.WidgetPanel,
    selectors: ["#elementor-panel-elements-search-input", "input[placeholder*='Search Widget' i]"],
    whatItIs: "Filter box over the widget library.",
    whenToUse: "Find Heading, Image, Button, or any widget by name instead of scrolling.",
    howTo: ["Click the search box.", "Type the widget name.", "Drag the result onto the canvas."],
  },
  {
    id: "atomic-elements",
    label: "Atomic Elements Grid",
    panel: ElementorPanel.WidgetPanel,
    selectors: [".elementor-panel-category-items", "#elementor-panel-elements-wrapper"],
    whatItIs: "The tile grid of building blocks: Div block, Flexbox, Tabs, Heading, Image, Paragraph, SVG, Button, YouTube, Divider, Video.",
    whenToUse: "Add any content block to the page.",
    howTo: ["Locate the tile (e.g. Heading).", "Drag it onto the canvas where you want it."],
  },
  {
    id: "custom-widget-ai",
    label: "Custom Widget (AI Upsell)",
    panel: ElementorPanel.WidgetPanel,
    selectors: [":has-text('Try for free')", ":has-text('Custom Widget')"],
    whatItIs: "Promotional panel for AI-generated custom widgets (paid feature).",
    whenToUse: "Never for routine editing — informational only, do not purchase without approval.",
    howTo: ["Ignore during normal editing."],
  },
  // Inspector tabs (appear when a widget is selected).
  {
    id: "tab-content",
    label: "Content Tab",
    panel: ElementorPanel.InspectorTabs,
    selectors: [".elementor-tab-control-content"],
    whatItIs: "Tab holding the selected widget's text, links, and media.",
    whenToUse: "Change what a widget says or links to.",
    howTo: ["Select the widget on canvas.", "Click the Content tab.", "Edit the fields."],
  },
  {
    id: "tab-style",
    label: "Style Tab",
    panel: ElementorPanel.InspectorTabs,
    selectors: [".elementor-tab-control-style"],
    whatItIs: "Tab for colors, fonts, spacing, and borders of the selected widget.",
    whenToUse: "Restyle a widget without touching other content.",
    howTo: ["Select the widget.", "Click the Style tab.", "Adjust colors, typography, or spacing."],
  },
  // Page settings (via main menu in this UI version).
  {
    id: "page-settings-open",
    label: "Page Settings",
    panel: ElementorPanel.PageSettings,
    selectors: ["button[aria-label*='Page Settings' i]", "#elementor-panel-footer-settings", "button:has-text('Page Settings')"],
    whatItIs: "Document-level settings: page title, status, featured image, hide title.",
    whenToUse: "Set metadata or hide the page title before publishing.",
    howTo: ["Open via the main menu or gear icon.", "Edit Title, Status, or Featured Image."],
  },
  // Navigator (open on the right in Image 1).
  {
    id: "navigator-toggle",
    label: "Structure Toggle Button",
    panel: ElementorPanel.Navigator,
    selectors: ["button[aria-label*='Structure' i]", "[class*='navigator-toggle']", "#elementor-panel-footer-navigator"],
    whatItIs: "Button toggling the Structure panel.",
    whenToUse: "Show or hide the page outline tree.",
    howTo: ["Click the structure icon.", "The panel opens or closes on the right."],
  },
  {
    id: "navigator-tree",
    label: "Structure Panel (Containers)",
    panel: ElementorPanel.Navigator,
    selectors: ["#elementor-navigator", "aside#elementor-navigator", ":has-text('Structure')"],
    whatItIs: "Outline listing every Container on the page (Image 1 shows a Container-only page).",
    whenToUse: "See the full page structure at a glance.",
    howTo: ["Read the Container list.", "Each row maps to one canvas section."],
  },
  {
    id: "navigator-row-toggle",
    label: "Container Row Expander",
    panel: ElementorPanel.Navigator,
    selectors: ["#elementor-navigator .elementor-navigator__element-toggle", ".elementor-navigator__element-toggle"],
    whatItIs: "Arrow beside each Container row revealing its inner widgets.",
    whenToUse: "Drill into a Container to select a nested widget.",
    howTo: ["Click the arrow on a Container row.", "Its widgets appear indented below."],
  },
  // History (top-bar clock in this UI version).
  {
    id: "history-open",
    label: "Revision History",
    panel: ElementorPanel.History,
    selectors: ["button[aria-label*='History' i]", "#elementor-panel-footer-history", ".elementor-panel-footer-history"],
    whatItIs: "List of every action in this session plus saved revisions.",
    whenToUse: "Undo a mistake or restore an earlier version.",
    howTo: ["Click the clock icon.", "Pick an earlier action or revision to revert."],
  },
  // Canvas.
  {
    id: "canvas-area",
    label: "Visual Canvas",
    panel: ElementorPanel.Canvas,
    selectors: ["#elementor-preview-responsive-wrapper", "#elementor-preview-iframe"],
    whatItIs: "Live preview of the homepage — hero headline, VIEW PRODUCTS button, content sections.",
    whenToUse: "All visual editing happens here.",
    howTo: ["Scroll the preview.", "Click elements to select them."],
  },
  {
    id: "canvas-inline-text",
    label: "Inline Text Editing",
    panel: ElementorPanel.Canvas,
    selectors: ["#elementor-preview-iframe .elementor-heading-title", ".elementor-widget-heading"],
    whatItIs: "Click-to-type headline text directly on the canvas (e.g. the hero headline).",
    whenToUse: "Fix wording without opening the side panel.",
    howTo: ["Click the headline text.", "Type the new wording.", "Click elsewhere to finish."],
  },
  {
    id: "canvas-add-section",
    label: "Add New Section",
    panel: ElementorPanel.Canvas,
    selectors: [".elementor-add-section-button", "[aria-label*='Add New Section' i]"],
    whatItIs: "The + button inserting a fresh layout section.",
    whenToUse: "Extend the page with new content areas.",
    howTo: ["Click + on the canvas.", "Pick a column structure.", "Drag widgets into the columns."],
  },
];

const optionsById = new Map(ELEMENTOR_OPTIONS.map((o) => [o.id, o]));

export function getOption(id: string): EditableOption | undefined {
  return optionsById.get(id);
}

export function optionsByPanel(panel: ElementorPanel): EditableOption[] {
  return ELEMENTOR_OPTIONS.filter((o) => o.panel === panel);
}

// ---------------------------------------------------------------------------
// One small function per option — locate + verify, errors name the step.
// ---------------------------------------------------------------------------

async function verifyOption(page: UsagePage, id: string): Promise<UsageStepResult> {
  const option = getOption(id);
  if (!option) throw new Error(`Unknown Elementor option id "${id}"`);
  return runUsageStep(id, async () => {
    const result = await locateOption(page, option);
    logUsage(id, result.found ? "present" : "absent");
    return result;
  });
}

export const verifyTopBarMenu = (page: UsagePage) => verifyOption(page, "topbar-menu");
export const verifyTopBarAdd = (page: UsagePage) => verifyOption(page, "topbar-add");
export const verifyTopBarHistory = (page: UsagePage) => verifyOption(page, "topbar-history");
export const verifyDocumentSwitcher = (page: UsagePage) => verifyOption(page, "document-switcher");
export const verifyDeviceDesktop = (page: UsagePage) => verifyOption(page, "device-desktop");
export const verifyDeviceTablet = (page: UsagePage) => verifyOption(page, "device-tablet");
export const verifyDeviceMobile = (page: UsagePage) => verifyOption(page, "device-mobile");
export const verifyTopBarPreview = (page: UsagePage) => verifyOption(page, "topbar-preview");
export const verifyPublishButton = (page: UsagePage) => verifyOption(page, "publish-button");
export const verifyPublishSettings = (page: UsagePage) => verifyOption(page, "publish-settings");
export const verifyPanelTabs = (page: UsagePage) => verifyOption(page, "panel-tabs");
export const verifyWidgetSearch = (page: UsagePage) => verifyOption(page, "widget-search");
export const verifyAtomicElements = (page: UsagePage) => verifyOption(page, "atomic-elements");
export const verifyCustomWidgetAi = (page: UsagePage) => verifyOption(page, "custom-widget-ai");
export const verifyContentTab = (page: UsagePage) => verifyOption(page, "tab-content");
export const verifyStyleTab = (page: UsagePage) => verifyOption(page, "tab-style");
export const verifyPageSettingsOpen = (page: UsagePage) => verifyOption(page, "page-settings-open");
export const verifyNavigatorToggle = (page: UsagePage) => verifyOption(page, "navigator-toggle");
export const verifyNavigatorTree = (page: UsagePage) => verifyOption(page, "navigator-tree");
export const verifyNavigatorRowToggle = (page: UsagePage) => verifyOption(page, "navigator-row-toggle");
export const verifyHistoryOpen = (page: UsagePage) => verifyOption(page, "history-open");
export const verifyCanvasArea = (page: UsagePage) => verifyOption(page, "canvas-area");
export const verifyCanvasInlineText = (page: UsagePage) => verifyOption(page, "canvas-inline-text");
export const verifyCanvasAddSection = (page: UsagePage) => verifyOption(page, "canvas-add-section");

/** Verify every catalogued option in panel order. Failures name their step. */
export async function verifyAllOptions(page: UsagePage): Promise<UsageStepResult[]> {
  return runUsageStep("verify-all", async () => {
    const results: UsageStepResult[] = [];
    for (const option of ELEMENTOR_OPTIONS) {
      results.push(await verifyOption(page, option.id));
    }
    const missing = results.filter((r) => !r.found).map((r) => r.optionId);
    logUsage("verify-all", `${results.length - missing.length}/${results.length} present${missing.length ? `; missing: ${missing.join(", ")}` : ""}`);
    return results;
  });
}

/** Grouped id lists for guide rendering, e.g. one table per panel. */
export function groupedOptionIds(): Array<{ panel: ElementorPanel; ids: string[] }> {
  return Object.values(ElementorPanel).map((panel) => ({
    panel,
    ids: optionsByPanel(panel).map((o) => o.id),
  })).filter((g) => g.ids.length > 0);
}
