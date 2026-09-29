/**
 * 01 - Editor Overview. All 24 options moved verbatim from
 * section-3-elementor-usage.ts — none lost. Source "image-1" where visible
 * in Image 1 (gx.site post-24 editor), else "assumed-awaiting-screenshot".
 */
import {
  ElementorPanel,
  type EditableOption,
  type ElementorSubsection,
  type UsagePage,
  type UsageStepResult,
} from "./shared/types";
import { locateOption, logUsage, runUsageStep } from "./shared/runner";

const ID = "01-editor-overview";
const byId = new Map<string, EditableOption>();

function opt(o: EditableOption): EditableOption {
  byId.set(o.id, o);
  return o;
}

export const SUBSECTION: ElementorSubsection = {
  id: ID,
  label: "01 - Editor Overview",
  description:
    "The Elementor editor at a glance: top bar, Elements panel, canvas, and the Structure panel. Start here to orient before editing.",
  screenshot: "docs/screenshots/elementor/01-editor-overview.png",
  screenshotVerified: false,
  options: [
    opt({
      id: "topbar-menu",
      label: "Main Menu",
      panel: ElementorPanel.TopBar,
      selectors: ["[aria-label*='Menu' i]", "#elementor-panel-header-menu-button", "header button:has-text('Menu')"],
      whatItIs: "Elementor logo button opening the main menu (Site Settings, Theme Builder, exit to WordPress).",
      whenToUse: "Reach site-wide settings or leave the editor back to the dashboard.",
      howTo: ["Click the Elementor logo top-left.", "Pick Site Settings or Exit to Dashboard."],
      source: "image-1",
    }),
    opt({
      id: "topbar-add",
      label: "Add New (+)",
      panel: ElementorPanel.TopBar,
      selectors: ["button[aria-label*='Add' i]", "header button:has-text('+')"],
      whatItIs: "Plus button for inserting new content from the top bar.",
      whenToUse: "Start a new section without scrolling the canvas.",
      howTo: ["Click +.", "Choose the block type to insert."],
      source: "image-1",
    }),
    opt({
      id: "topbar-history",
      label: "History (Clock)",
      panel: ElementorPanel.TopBar,
      selectors: ["button[aria-label*='History' i]", "header [class*='history']"],
      whatItIs: "Clock icon opening actions history and saved revisions.",
      whenToUse: "Undo a mistake made minutes ago, or restore yesterday's version.",
      howTo: ["Click the clock icon.", "Pick an earlier action or revision to revert."],
      source: "image-1",
    }),
    opt({
      id: "document-switcher",
      label: "Document Switcher (Home)",
      panel: ElementorPanel.TopBar,
      selectors: ["button:has-text('Home')", "[aria-label*='Document' i]", "#elementor-panel-header-title"],
      whatItIs: "Dropdown showing the open page (Home) — switch documents without exiting.",
      whenToUse: "Jump to another page's editor from inside Elementor.",
      howTo: ["Click Home.", "Pick another page from the list."],
      source: "image-1",
    }),
    opt({
      id: "device-desktop",
      label: "Desktop Preview",
      panel: ElementorPanel.Responsive,
      selectors: ["button[aria-label*='Desktop' i]"],
      whatItIs: "Desktop-width canvas preview (default).",
      whenToUse: "Edit the full-width layout.",
      howTo: ["Click the monitor icon.", "Canvas returns to desktop width."],
      source: "image-1",
    }),
    opt({
      id: "device-tablet",
      label: "Tablet Preview",
      panel: ElementorPanel.Responsive,
      selectors: ["button[aria-label*='Tablet' i]"],
      whatItIs: "Tablet-width canvas preview.",
      whenToUse: "Check stacking and spacing on tablets before publishing.",
      howTo: ["Click the tablet icon.", "Fix any overlap, then return to desktop."],
      source: "image-1",
    }),
    opt({
      id: "device-mobile",
      label: "Mobile Preview",
      panel: ElementorPanel.Responsive,
      selectors: ["button[aria-label*='Mobile' i]"],
      whatItIs: "Phone-width canvas preview.",
      whenToUse: "Always before publishing — most visitors arrive on phones.",
      howTo: ["Click the phone icon.", "Verify text size and button reachability."],
      source: "image-1",
    }),
    opt({
      id: "topbar-preview",
      label: "Preview Changes (Eye)",
      panel: ElementorPanel.TopBar,
      selectors: ["button[aria-label*='Preview' i]"],
      whatItIs: "Eye icon opening the unsaved draft in a new tab.",
      whenToUse: "Check edits look right before publishing.",
      howTo: ["Click the eye icon.", "Review the preview tab, then close it."],
      source: "image-1",
    }),
    opt({
      id: "publish-button",
      label: "Publish",
      panel: ElementorPanel.Publishing,
      selectors: ["button:has-text('Publish')", "#elementor-panel-saver-button-publish", "#elementor-panel-footer-saver-publish"],
      whatItIs: "Green button saving all edits live.",
      whenToUse: "Only after previewing on desktop and mobile.",
      howTo: ["Review changes.", "Click Publish.", "Verify the live page in an Incognito window."],
      source: "image-1",
    }),
    opt({
      id: "publish-settings",
      label: "Publish Settings (Arrow)",
      panel: ElementorPanel.Publishing,
      selectors: ["button[aria-label*='Publish settings' i]", "button[aria-label*='Save options' i]"],
      whatItIs: "Purple arrow beside Publish with extra save options (Save Draft, Save Template).",
      whenToUse: "Save work-in-progress without going live, or reuse the design as a template.",
      howTo: ["Click the purple arrow.", "Pick Save Draft or Save as Template."],
      source: "image-1",
    }),
    opt({
      id: "panel-tabs",
      label: "Panel Tabs (Widgets/Components/Globals)",
      panel: ElementorPanel.WidgetPanel,
      selectors: [".elementor-panel-navigation-tab:has-text('Widgets')", "[role='tab']:has-text('Widgets')", "button:has-text('Components')"],
      whatItIs: "Three tabs switching the left panel between widgets, components, and global styles.",
      whenToUse: "Find prebuilt components or edit site-wide global colors/fonts.",
      howTo: ["Click Widgets, Components, or Globals.", "The panel content switches."],
      source: "image-1",
    }),
    opt({
      id: "widget-search",
      label: "Search Widget",
      panel: ElementorPanel.WidgetPanel,
      selectors: ["#elementor-panel-elements-search-input", "input[placeholder*='Search Widget' i]"],
      whatItIs: "Filter box over the widget library.",
      whenToUse: "Find Heading, Image, Button, or any widget by name instead of scrolling.",
      howTo: ["Click the search box.", "Type the widget name.", "Drag the result onto the canvas."],
      source: "image-1",
    }),
    opt({
      id: "atomic-elements",
      label: "Atomic Elements Grid",
      panel: ElementorPanel.WidgetPanel,
      selectors: [".elementor-panel-category-items", "#elementor-panel-elements-wrapper"],
      whatItIs: "The tile grid of building blocks: Div block, Flexbox, Tabs, Heading, Image, Paragraph, SVG, Button, YouTube, Divider, Video.",
      whenToUse: "Add any content block to the page.",
      howTo: ["Locate the tile (e.g. Heading).", "Drag it onto the canvas where you want it."],
      source: "image-1",
    }),
    opt({
      id: "custom-widget-ai",
      label: "Custom Widget (AI Upsell)",
      panel: ElementorPanel.WidgetPanel,
      selectors: [":has-text('Try for free')", ":has-text('Custom Widget')"],
      whatItIs: "Promotional panel for AI-generated custom widgets (paid feature).",
      whenToUse: "Never for routine editing — informational only, do not purchase without approval.",
      howTo: ["Ignore during normal editing."],
      source: "image-1",
    }),
    opt({
      id: "tab-content",
      label: "Content Tab",
      panel: ElementorPanel.InspectorTabs,
      selectors: [".elementor-tab-control-content"],
      whatItIs: "Tab holding the selected widget's text, links, and media.",
      whenToUse: "Change what a widget says or links to.",
      howTo: ["Select the widget on canvas.", "Click the Content tab.", "Edit the fields."],
      precondition: "Select any widget on the canvas first.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "tab-style",
      label: "Style Tab",
      panel: ElementorPanel.InspectorTabs,
      selectors: [".elementor-tab-control-style"],
      whatItIs: "Tab for colors, fonts, spacing, and borders of the selected widget.",
      whenToUse: "Restyle a widget without touching other content.",
      howTo: ["Select the widget.", "Click the Style tab.", "Adjust colors, typography, or spacing."],
      precondition: "Select any widget on the canvas first.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "page-settings-open",
      label: "Page Settings",
      panel: ElementorPanel.PageSettings,
      selectors: ["button[aria-label*='Page Settings' i]", "#elementor-panel-footer-settings", "button:has-text('Page Settings')"],
      whatItIs: "Document-level settings: page title, status, featured image, hide title.",
      whenToUse: "Set metadata or hide the page title before publishing.",
      howTo: ["Open via the main menu or gear icon.", "Edit Title, Status, or Featured Image."],
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "navigator-toggle",
      label: "Structure Toggle Button",
      panel: ElementorPanel.Navigator,
      selectors: ["button[aria-label*='Structure' i]", "[class*='navigator-toggle']", "#elementor-panel-footer-navigator"],
      whatItIs: "Button toggling the Structure panel.",
      whenToUse: "Show or hide the page outline tree.",
      howTo: ["Click the structure icon.", "The panel opens or closes on the right."],
      source: "image-1",
    }),
    opt({
      id: "navigator-tree",
      label: "Structure Panel (Containers)",
      panel: ElementorPanel.Navigator,
      selectors: ["#elementor-navigator", "aside#elementor-navigator", ":has-text('Structure')"],
      whatItIs: "Outline listing every Container on the page (Image 1 shows a Container-only page).",
      whenToUse: "See the full page structure at a glance.",
      howTo: ["Read the Container list.", "Each row maps to one canvas section."],
      source: "image-1",
    }),
    opt({
      id: "navigator-row-toggle",
      label: "Container Row Expander",
      panel: ElementorPanel.Navigator,
      selectors: ["#elementor-navigator .elementor-navigator__element-toggle", ".elementor-navigator__element-toggle"],
      whatItIs: "Arrow beside each Container row revealing its inner widgets.",
      whenToUse: "Drill into a Container to select a nested widget.",
      howTo: ["Click the arrow on a Container row.", "Its widgets appear indented below."],
      source: "image-1",
    }),
    opt({
      id: "history-open",
      label: "Revision History",
      panel: ElementorPanel.History,
      selectors: ["button[aria-label*='History' i]", "#elementor-panel-footer-history", ".elementor-panel-footer-history"],
      whatItIs: "List of every action in this session plus saved revisions.",
      whenToUse: "Undo a mistake or restore an earlier version.",
      howTo: ["Click the clock icon.", "Pick an earlier action or revision to revert."],
      source: "image-1",
    }),
    opt({
      id: "canvas-area",
      label: "Visual Canvas",
      panel: ElementorPanel.Canvas,
      selectors: ["#elementor-preview-responsive-wrapper", "#elementor-preview-iframe"],
      whatItIs: "Live preview of the homepage — hero headline, VIEW PRODUCTS button, content sections.",
      whenToUse: "All visual editing happens here.",
      howTo: ["Scroll the preview.", "Click elements to select them."],
      source: "image-1",
    }),
    opt({
      id: "canvas-inline-text",
      label: "Inline Text Editing",
      panel: ElementorPanel.Canvas,
      selectors: ["#elementor-preview-iframe .elementor-heading-title", ".elementor-widget-heading"],
      whatItIs: "Click-to-type headline text directly on the canvas (e.g. the hero headline).",
      whenToUse: "Fix wording without opening the side panel.",
      howTo: ["Click the headline text.", "Type the new wording.", "Click elsewhere to finish."],
      precondition: "Canvas loaded with text widgets visible.",
      source: "image-1",
    }),
    opt({
      id: "canvas-add-section",
      label: "Add New Section",
      panel: ElementorPanel.Canvas,
      selectors: [".elementor-add-section-button", "[aria-label*='Add New Section' i]"],
      whatItIs: "The + button inserting a fresh layout section.",
      whenToUse: "Extend the page with new content areas.",
      howTo: ["Click + on the canvas.", "Pick a column structure.", "Drag widgets into the columns."],
      source: "assumed-awaiting-screenshot",
    }),
  ],
};

async function check(page: UsagePage, id: string): Promise<UsageStepResult> {
  const option = byId.get(id);
  if (!option) throw new Error(`Unknown Elementor option id "${id}"`);
  return runUsageStep(`${ID}:${id}:verify`, async () => {
    const result = await locateOption(page, ID, option);
    logUsage(`${ID}:${id}:verify`, result.status);
    return result;
  });
}

export const verifyTopBarMenu = (page: UsagePage) => check(page, "topbar-menu");
export const verifyTopBarAdd = (page: UsagePage) => check(page, "topbar-add");
export const verifyTopBarHistory = (page: UsagePage) => check(page, "topbar-history");
export const verifyDocumentSwitcher = (page: UsagePage) => check(page, "document-switcher");
export const verifyDeviceDesktop = (page: UsagePage) => check(page, "device-desktop");
export const verifyDeviceTablet = (page: UsagePage) => check(page, "device-tablet");
export const verifyDeviceMobile = (page: UsagePage) => check(page, "device-mobile");
export const verifyTopBarPreview = (page: UsagePage) => check(page, "topbar-preview");
export const verifyPublishButton = (page: UsagePage) => check(page, "publish-button");
export const verifyPublishSettings = (page: UsagePage) => check(page, "publish-settings");
export const verifyPanelTabs = (page: UsagePage) => check(page, "panel-tabs");
export const verifyWidgetSearch = (page: UsagePage) => check(page, "widget-search");
export const verifyAtomicElements = (page: UsagePage) => check(page, "atomic-elements");
export const verifyCustomWidgetAi = (page: UsagePage) => check(page, "custom-widget-ai");
export const verifyContentTab = (page: UsagePage) => check(page, "tab-content");
export const verifyStyleTab = (page: UsagePage) => check(page, "tab-style");
export const verifyPageSettingsOpen = (page: UsagePage) => check(page, "page-settings-open");
export const verifyNavigatorToggle = (page: UsagePage) => check(page, "navigator-toggle");
export const verifyNavigatorTree = (page: UsagePage) => check(page, "navigator-tree");
export const verifyNavigatorRowToggle = (page: UsagePage) => check(page, "navigator-row-toggle");
export const verifyHistoryOpen = (page: UsagePage) => check(page, "history-open");
export const verifyCanvasArea = (page: UsagePage) => check(page, "canvas-area");
export const verifyCanvasInlineText = (page: UsagePage) => check(page, "canvas-inline-text");
export const verifyCanvasAddSection = (page: UsagePage) => check(page, "canvas-add-section");

export async function verifyAll(page: UsagePage): Promise<UsageStepResult[]> {
  return runUsageStep(`${ID}:verify-all`, async () => {
    const results: UsageStepResult[] = [];
    for (const option of SUBSECTION.options) results.push(await check(page, option.id));
    const missing = results.filter((r) => !r.found).map((r) => r.optionId);
    logUsage(`${ID}:verify-all`, `${results.length - missing.length}/${results.length} present${missing.length ? `; missing: ${missing.join(", ")}` : ""}`);
    return results;
  });
}
