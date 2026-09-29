/**
 * 04 - Page Settings. Per-page metadata: title, status, featured image.
 * ASSUMED - awaiting screenshot: docs/screenshots/elementor/04-page-settings.png
 */
import {
  ElementorPanel,
  type EditableOption,
  type ElementorSubsection,
  type UsagePage,
  type UsageStepResult,
} from "./shared/types";
import { locateOption, logUsage, runUsageStep } from "./shared/runner";

const ID = "04-page-settings";
const byId = new Map<string, EditableOption>();

function opt(o: EditableOption): EditableOption {
  byId.set(o.id, o);
  return o;
}

export const SUBSECTION: ElementorSubsection = {
  id: ID,
  label: "04 - Page Settings",
  description:
    "Page Settings describe this one page only: its title, draft/published status, URL slug, and featured image. Safe metadata work for content managers.",
  screenshot: "docs/screenshots/elementor/04-page-settings.png",
  screenshotVerified: false,
  options: [
    opt({
      id: "page-doc-title",
      label: "Document Title",
      panel: ElementorPanel.PageSettings,
      selectors: ["input[data-setting='title']", "input[placeholder*='Add title' i]"],
      whatItIs: "The page's admin title (also used for SEO when the design hides it).",
      whenToUse: "Rename the page in listings and browser tabs.",
      howTo: ["Open Page Settings.", "Type the new title."],
      precondition: "Open Page Settings via the main menu or gear icon.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "page-doc-status",
      label: "Status & Visibility",
      panel: ElementorPanel.PageSettings,
      selectors: ["select[data-setting='post_status']", ":has-text('Status')"],
      whatItIs: "Draft vs Published switch for this page.",
      whenToUse: "Hide a page while reworking it, then re-publish.",
      howTo: ["Open Page Settings.", "Flip Status to Draft or Published.", "Update."],
      precondition: "Open Page Settings via the main menu or gear icon.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "page-featured-image",
      label: "Featured Image",
      panel: ElementorPanel.PageSettings,
      selectors: ["button:has-text('Featured Image')", "[data-setting='featured_image']"],
      whatItIs: "The page's social-share and listing thumbnail.",
      whenToUse: "Set the preview image shown on Facebook/WhatsApp shares.",
      howTo: ["Open Page Settings.", "Click Featured Image.", "Pick from the Media Library."],
      precondition: "Open Page Settings via the main menu or gear icon.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "page-hide-title",
      label: "Hide Title",
      panel: ElementorPanel.PageSettings,
      selectors: ["[data-setting='hide_title']", ":has-text('Hide Title')"],
      whatItIs: "Toggle removing the auto-printed page title from the design.",
      whenToUse: "Custom hero designs that already contain the title as a widget.",
      howTo: ["Open Page Settings.", "Enable Hide Title.", "Confirm the design still reads well."],
      precondition: "Open Page Settings via the main menu or gear icon.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "page-template-layout",
      label: "Page Template",
      panel: ElementorPanel.PageSettings,
      selectors: ["select[data-setting='template']", ":has-text('Page Layout')"],
      whatItIs: "Full-width vs default theme wrapper for this page.",
      whenToUse: "Give landing pages edge-to-edge Elementor canvas.",
      howTo: ["Open Page Settings.", "Pick Elementor Full Width or Canvas.", "Check header/footer visibility."],
      precondition: "Open Page Settings via the main menu or gear icon.",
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

export const verifyPageDocTitle = (page: UsagePage) => check(page, "page-doc-title");
export const verifyPageDocStatus = (page: UsagePage) => check(page, "page-doc-status");
export const verifyPageFeaturedImage = (page: UsagePage) => check(page, "page-featured-image");
export const verifyPageHideTitle = (page: UsagePage) => check(page, "page-hide-title");
export const verifyPageTemplateLayout = (page: UsagePage) => check(page, "page-template-layout");

export async function verifyAll(page: UsagePage): Promise<UsageStepResult[]> {
  return runUsageStep(`${ID}:verify-all`, async () => {
    const results: UsageStepResult[] = [];
    for (const option of SUBSECTION.options) results.push(await check(page, option.id));
    const missing = results.filter((r) => !r.found).map((r) => r.optionId);
    logUsage(`${ID}:verify-all`, `${results.length - missing.length}/${results.length} present${missing.length ? `; missing: ${missing.join(", ")}` : ""}`);
    return results;
  });
}
