/**
 * 05 - Widget Panel. Individual widget tiles plus Components/Globals tabs.
 * ASSUMED - awaiting screenshot: docs/screenshots/elementor/05-widget-panel.png
 * (panel chrome verified in Image 1; per-tile detail assumed).
 */
import {
  ElementorPanel,
  type EditableOption,
  type ElementorSubsection,
  type UsagePage,
  type UsageStepResult,
} from "./shared/types";
import { locateOption, logUsage, runUsageStep } from "./shared/runner";

const ID = "05-widget-panel";
const byId = new Map<string, EditableOption>();

function opt(o: EditableOption): EditableOption {
  byId.set(o.id, o);
  return o;
}

const TILE_howTo = (name: string) => [
  `Type "${name}" in the widget search box.`,
  `Drag the ${name} tile onto the canvas.`,
];

export const SUBSECTION: ElementorSubsection = {
  id: ID,
  label: "05 - Widget Panel",
  description:
    "The widget library in detail: the most-used tiles, the Components tab for prebuilt patterns, and the Globals tab for site-wide styles.",
  screenshot: "docs/screenshots/elementor/05-widget-panel.png",
  screenshotVerified: false,
  options: [
    opt({
      id: "widget-heading",
      label: "Heading Widget",
      panel: ElementorPanel.WidgetPanel,
      selectors: [".elementor-element-wrapper:has-text('Heading')", ":has-text('Heading')"],
      whatItIs: "Titles and section headlines with size levels (H1–H6).",
      whenToUse: "Add or change any headline on the page.",
      howTo: TILE_howTo("Heading"),
      source: "image-1",
    }),
    opt({
      id: "widget-image",
      label: "Image Widget",
      panel: ElementorPanel.WidgetPanel,
      selectors: [".elementor-element-wrapper:has-text('Image')"],
      whatItIs: "Single photo with link, caption, and size controls.",
      whenToUse: "Place banners, photos, and logos.",
      howTo: TILE_howTo("Image"),
      source: "image-1",
    }),
    opt({
      id: "widget-button",
      label: "Button Widget",
      panel: ElementorPanel.WidgetPanel,
      selectors: [".elementor-element-wrapper:has-text('Button')"],
      whatItIs: "Clickable call-to-action with URL and styling.",
      whenToUse: "Add VIEW PRODUCTS-style links anywhere.",
      howTo: TILE_howTo("Button"),
      source: "image-1",
    }),
    opt({
      id: "widget-text-editor",
      label: "Text Editor Widget",
      panel: ElementorPanel.WidgetPanel,
      selectors: [".elementor-element-wrapper:has-text('Text Editor')", ".elementor-element-wrapper:has-text('Paragraph')"],
      whatItIs: "Rich paragraph text with formatting toolbar.",
      whenToUse: "Body copy, descriptions, and announcements.",
      howTo: TILE_howTo("Text Editor"),
      source: "image-1",
    }),
    opt({
      id: "widget-video",
      label: "Video Widget",
      panel: ElementorPanel.WidgetPanel,
      selectors: [".elementor-element-wrapper:has-text('Video')", ".elementor-element-wrapper:has-text('YouTube')"],
      whatItIs: "Embedded YouTube/self-hosted video player.",
      whenToUse: "Product demos and testimonial clips.",
      howTo: TILE_howTo("Video"),
      source: "image-1",
    }),
    opt({
      id: "widget-divider",
      label: "Divider Widget",
      panel: ElementorPanel.WidgetPanel,
      selectors: [".elementor-element-wrapper:has-text('Divider')"],
      whatItIs: "Horizontal rule separating content blocks.",
      whenToUse: "Visual breathing room between sections.",
      howTo: TILE_howTo("Divider"),
      source: "image-1",
    }),
    opt({
      id: "components-tab",
      label: "Components Tab",
      panel: ElementorPanel.WidgetPanel,
      selectors: ["[role='tab']:has-text('Components')", "button:has-text('Components')"],
      whatItIs: "Prebuilt pattern groups beyond single widgets.",
      whenToUse: "Insert ready-made headers, heroes, and feature grids.",
      howTo: ["Click the Components tab.", "Browse and insert a pattern."],
      source: "image-1",
    }),
    opt({
      id: "globals-tab",
      label: "Globals Tab",
      panel: ElementorPanel.WidgetPanel,
      selectors: ["[role='tab']:has-text('Globals')", "button:has-text('Globals')"],
      whatItIs: "Site-wide colors and fonts shared by every widget.",
      whenToUse: "Rebrand once instead of editing widget by widget.",
      howTo: ["Click the Globals tab.", "Edit a global color or font.", "Every linked widget updates."],
      source: "image-1",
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

export const verifyWidgetHeading = (page: UsagePage) => check(page, "widget-heading");
export const verifyWidgetImage = (page: UsagePage) => check(page, "widget-image");
export const verifyWidgetButton = (page: UsagePage) => check(page, "widget-button");
export const verifyWidgetTextEditor = (page: UsagePage) => check(page, "widget-text-editor");
export const verifyWidgetVideo = (page: UsagePage) => check(page, "widget-video");
export const verifyWidgetDivider = (page: UsagePage) => check(page, "widget-divider");
export const verifyComponentsTab = (page: UsagePage) => check(page, "components-tab");
export const verifyGlobalsTab = (page: UsagePage) => check(page, "globals-tab");

export async function verifyAll(page: UsagePage): Promise<UsageStepResult[]> {
  return runUsageStep(`${ID}:verify-all`, async () => {
    const results: UsageStepResult[] = [];
    for (const option of SUBSECTION.options) results.push(await check(page, option.id));
    const missing = results.filter((r) => !r.found).map((r) => r.optionId);
    logUsage(`${ID}:verify-all`, `${results.length - missing.length}/${results.length} present${missing.length ? `; missing: ${missing.join(", ")}` : ""}`);
    return results;
  });
}
