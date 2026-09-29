/**
 * Section 3 — Elementor usage (section-3-elementor-usage.ts).
 *
 * Single responsibility: demonstrate how to USE Elementor efficiently once
 * the editor is open. Nothing from section-3-entry.ts (Visit Site, live-site
 * button, Pages-row link) is repeated here.
 *
 * ASSUMPTIONS (no reference image was attached — built from the standard
 * Elementor 3.x editor workspace; send Image 1 and this file will be aligned
 * control-for-control):
 * - Left panel with Elements widgets, panel search, and Content/Style tabs.
 * - Panel footer: History, Responsive switcher, Navigator, Page Settings.
 * - Top bar: document title, device preview icons, Preview, Publish/Update.
 * - Canvas: sections/columns with handles, inline text editing, right-click.
 *
 * Design: one small, clearly named function per option. All share runUsageStep
 * for uniform error handling + logging. ELEMENTOR_OPTIONS is the single
 * catalog — to add an option, append one entry; groups render automatically.
 */

export enum ElementorPanel {
  TopBar = "Top Bar",
  WidgetPanel = "Widget / Elements Panel",
  InspectorTabs = "Content & Style Tabs",
  PageSettings = "Page Settings (Gear)",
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
// Catalog: every editable option, grouped by panel. Append-only.
// ---------------------------------------------------------------------------

export const ELEMENTOR_OPTIONS: EditableOption[] = [
  // Top bar.
  {
    id: "topbar-document-title",
    label: "Document Title",
    panel: ElementorPanel.TopBar,
    selectors: ["#elementor-panel-header-title", ".elementor-panel-header-title"],
    whatItIs: "The name of the page currently open in the editor.",
    whenToUse: "Confirm you are editing the intended page before changing anything.",
    howTo: ["Glance at the top bar title.", "If it is the wrong page, exit and reopen the correct one."],
  },
  {
    id: "topbar-preview",
    label: "Preview Changes",
    panel: ElementorPanel.TopBar,
    selectors: ["button[aria-label*='Preview' i]", "#elementor-panel-footer-preview"],
    whatItIs: "Opens the current unsaved draft in a new tab.",
    whenToUse: "Check your edits look right before publishing.",
    howTo: ["Click the eye icon.", "Review the preview tab, then close it."],
  },
  // Widget panel.
  {
    id: "widget-search",
    label: "Search Widgets",
    panel: ElementorPanel.WidgetPanel,
    selectors: ["#elementor-panel-elements-search-input"],
    whatItIs: "Filter box over the widget library.",
    whenToUse: "Find Heading, Image, Button, or any widget by name instead of scrolling.",
    howTo: ["Click the search box.", "Type the widget name.", "Drag the result onto the canvas."],
  },
  {
    id: "widget-grid",
    label: "Basic Widgets Grid",
    panel: ElementorPanel.WidgetPanel,
    selectors: [".elementor-panel-category-basic", "#elementor-panel-elements-wrapper"],
    whatItIs: "The grid of draggable content blocks (Heading, Text, Image, Button…).",
    whenToUse: "Add new content to the page.",
    howTo: ["Pick a widget tile.", "Drag it onto the canvas where you want it."],
  },
  // Inspector tabs.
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
  // Page settings.
  {
    id: "page-settings-open",
    label: "Page Settings Icon",
    panel: ElementorPanel.PageSettings,
    selectors: ["button[aria-label*='Page Settings' i]", "#elementor-panel-footer-settings"],
    whatItIs: "Gear icon opening document-level settings.",
    whenToUse: "Set page title, status, featured image, or hide the page title.",
    howTo: ["Click the gear icon.", "Edit Title, Status, or Featured Image.", "Return via the Elements icon."],
  },
  {
    id: "page-settings-panel",
    label: "Page Settings Panel",
    panel: ElementorPanel.PageSettings,
    selectors: ["#elementor-panel-page-editor", "#elementor-controls"],
    whatItIs: "The settings form itself (title, slug, status, featured image).",
    whenToUse: "Review or change document metadata before publishing.",
    howTo: ["Open Page Settings.", "Update the fields.", "Publish to apply."],
  },
  // Navigator.
  {
    id: "navigator-toggle",
    label: "Structure Toggle Button",
    panel: ElementorPanel.Navigator,
    selectors: ["button[aria-label*='Structure' i]", "[class*='navigator-toggle']", "#elementor-panel-footer-navigator"],
    whatItIs: "Button opening the page outline tree.",
    whenToUse: "Select nested sections that are hard to click on canvas.",
    howTo: ["Click the structure icon.", "The Navigator window opens on the right."],
  },
  {
    id: "navigator-tree",
    label: "Structure Hierarchy Window",
    panel: ElementorPanel.Navigator,
    selectors: ["#elementor-navigator", "aside#elementor-navigator"],
    whatItIs: "Tree view of every section, column, and widget on the page.",
    whenToUse: "Reorder, duplicate, or delete sections safely.",
    howTo: ["Drag rows up or down to reorder.", "Right-click a row to duplicate or delete."],
  },
  // History.
  {
    id: "history-open",
    label: "Revision History",
    panel: ElementorPanel.History,
    selectors: ["#elementor-panel-footer-history", ".elementor-panel-footer-history"],
    whatItIs: "List of every action taken in this editing session plus saved revisions.",
    whenToUse: "Undo a mistake or restore an earlier version.",
    howTo: ["Click the clock icon.", "Pick an earlier action or revision to revert."],
  },
  // Responsive.
  {
    id: "responsive-switcher",
    label: "Device Switcher (Mobile/Tablet)",
    panel: ElementorPanel.Responsive,
    selectors: ["header button[aria-label*='Mobile' i]", "header button[aria-label*='Responsive' i]", "#elementor-panel-footer-responsive", ".elementor-responsive-switcher"],
    whatItIs: "Preview switcher for desktop, tablet, and mobile widths.",
    whenToUse: "Always, before publishing — verify the mobile layout.",
    howTo: ["Click the mobile icon.", "Check stacking and spacing.", "Switch back to desktop."],
  },
  // Publishing.
  {
    id: "publish-button",
    label: "Publish / Update",
    panel: ElementorPanel.Publishing,
    selectors: ["#elementor-panel-saver-button-publish", "#elementor-panel-footer-saver-publish", "header button:has-text('Publish')"],
    whatItIs: "Green button saving all edits live.",
    whenToUse: "Only after previewing on desktop and mobile.",
    howTo: ["Review changes.", "Click Publish / Update.", "Verify the live page in an Incognito window."],
  },
  // Canvas.
  {
    id: "canvas-area",
    label: "Visual Canvas",
    panel: ElementorPanel.Canvas,
    selectors: ["#elementor-preview-responsive-wrapper", "#elementor-preview-iframe"],
    whatItIs: "The live preview of the page — click text and images to edit in place.",
    whenToUse: "All visual editing happens here.",
    howTo: ["Click any text to type directly.", "Click an image to replace it.", "Drag section edges to resize."],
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

export const verifyTopBarDocumentTitle = (page: UsagePage) => verifyOption(page, "topbar-document-title");
export const verifyTopBarPreview = (page: UsagePage) => verifyOption(page, "topbar-preview");
export const verifyWidgetSearch = (page: UsagePage) => verifyOption(page, "widget-search");
export const verifyWidgetGrid = (page: UsagePage) => verifyOption(page, "widget-grid");
export const verifyContentTab = (page: UsagePage) => verifyOption(page, "tab-content");
export const verifyStyleTab = (page: UsagePage) => verifyOption(page, "tab-style");
export const verifyPageSettingsOpen = (page: UsagePage) => verifyOption(page, "page-settings-open");
export const verifyPageSettingsPanel = (page: UsagePage) => verifyOption(page, "page-settings-panel");
export const verifyNavigatorToggle = (page: UsagePage) => verifyOption(page, "navigator-toggle");
export const verifyNavigatorTree = (page: UsagePage) => verifyOption(page, "navigator-tree");
export const verifyHistoryOpen = (page: UsagePage) => verifyOption(page, "history-open");
export const verifyResponsiveSwitcher = (page: UsagePage) => verifyOption(page, "responsive-switcher");
export const verifyPublishButton = (page: UsagePage) => verifyOption(page, "publish-button");
export const verifyCanvasArea = (page: UsagePage) => verifyOption(page, "canvas-area");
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
