/**
 * 07 - Container Settings. Layout and style of Container sections.
 * ASSUMED - awaiting screenshot: docs/screenshots/elementor/07-container-settings.png
 */
import {
  ElementorPanel,
  type EditableOption,
  type ElementorSubsection,
  type UsagePage,
  type UsageStepResult,
} from "./shared/types";
import { locateOption, logUsage, runUsageStep } from "./shared/runner";

const ID = "07-container-settings";
const byId = new Map<string, EditableOption>();

function opt(o: EditableOption): EditableOption {
  byId.set(o.id, o);
  return o;
}

const NEEDS_CONTAINER = "Select a Container on the canvas or in the Structure panel first.";

export const SUBSECTION: ElementorSubsection = {
  id: ID,
  label: "07 - Container Settings",
  description:
    "Containers are the layout boxes holding widgets. Their settings control direction, width, height, gaps, and backgrounds for whole sections at once.",
  screenshot: "docs/screenshots/elementor/07-container-settings.png",
  screenshotVerified: false,
  options: [
    opt({
      id: "container-direction",
      label: "Direction (Row/Column)",
      panel: ElementorPanel.ContainerSettings,
      selectors: [":has-text('Direction')"],
      whatItIs: "Whether inner widgets flow horizontally or vertically.",
      whenToUse: "Side-by-side features vs stacked content.",
      howTo: ["Select the Container.", "Set Direction to Row or Column."],
      precondition: NEEDS_CONTAINER,
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "container-content-width",
      label: "Content Width",
      panel: ElementorPanel.ContainerSettings,
      selectors: [":has-text('Content Width')"],
      whatItIs: "Boxed vs full-width behavior of this Container.",
      whenToUse: "Edge-to-edge hero banners vs contained text blocks.",
      howTo: ["Select the Container.", "Pick Boxed or Full Width."],
      precondition: NEEDS_CONTAINER,
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "container-min-height",
      label: "Minimum Height",
      panel: ElementorPanel.ContainerSettings,
      selectors: [":has-text('Min Height')"],
      whatItIs: "Guaranteed vertical size (e.g. full-viewport heroes).",
      whenToUse: "Tall banner sections that must fill the screen.",
      howTo: ["Select the Container.", "Set Min Height (px or VH)."],
      precondition: NEEDS_CONTAINER,
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "container-background",
      label: "Container Background",
      panel: ElementorPanel.ContainerSettings,
      selectors: [":has-text('Background Type')", ":has-text('Background')"],
      whatItIs: "Color, gradient, image, or video behind the whole section.",
      whenToUse: "Hero imagery and tinted content bands.",
      howTo: ["Select the Container.", "Style tab → Background.", "Pick color or upload an image."],
      precondition: NEEDS_CONTAINER,
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "container-gap",
      label: "Items Gap",
      panel: ElementorPanel.ContainerSettings,
      selectors: [":has-text('Items Gap')", ":has-text('Gap between')"],
      whatItIs: "Spacing between widgets inside the Container.",
      whenToUse: "Even rhythm without per-widget margins.",
      howTo: ["Select the Container.", "Adjust the Gap slider."],
      precondition: NEEDS_CONTAINER,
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

export const verifyContainerDirection = (page: UsagePage) => check(page, "container-direction");
export const verifyContainerContentWidth = (page: UsagePage) => check(page, "container-content-width");
export const verifyContainerMinHeight = (page: UsagePage) => check(page, "container-min-height");
export const verifyContainerBackground = (page: UsagePage) => check(page, "container-background");
export const verifyContainerGap = (page: UsagePage) => check(page, "container-gap");

export async function verifyAll(page: UsagePage): Promise<UsageStepResult[]> {
  return runUsageStep(`${ID}:verify-all`, async () => {
    const results: UsageStepResult[] = [];
    for (const option of SUBSECTION.options) results.push(await check(page, option.id));
    const missing = results.filter((r) => !r.found).map((r) => r.optionId);
    logUsage(`${ID}:verify-all`, `${results.length - missing.length}/${results.length} present${missing.length ? `; missing: ${missing.join(", ")}` : ""}`);
    return results;
  });
}
