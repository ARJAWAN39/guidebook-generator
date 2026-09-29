/**
 * 03 - Site Settings. Global website configuration inside Elementor.
 * ASSUMED - awaiting screenshot: docs/screenshots/elementor/03-site-settings.png
 */
import {
  ElementorPanel,
  type EditableOption,
  type ElementorSubsection,
  type UsagePage,
  type UsageStepResult,
} from "./shared/types";
import { locateOption, logUsage, runUsageStep } from "./shared/runner";

const ID = "03-site-settings";
const byId = new Map<string, EditableOption>();

function opt(o: EditableOption): EditableOption {
  byId.set(o.id, o);
  return o;
}

export const SUBSECTION: ElementorSubsection = {
  id: ID,
  label: "03 - Site Settings",
  description:
    "Site Settings change the whole website at once (identity, layout width, typography, lightbox). Touch only when the design brief requires it.",
  screenshot: "docs/screenshots/elementor/03-site-settings.png",
  screenshotVerified: false,
  options: [
    opt({
      id: "site-identity",
      label: "Site Identity",
      panel: ElementorPanel.SiteSettings,
      selectors: ["button:has-text('Site Identity')", ":has-text('Site Name')"],
      whatItIs: "Global site name, description, and site icon (favicon).",
      whenToUse: "Rebrand text shown in browser tabs and search results.",
      howTo: ["Open Site Settings.", "Edit Site Identity fields.", "Publish."],
      precondition: "Open the main menu, then Site Settings.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "site-layout-width",
      label: "Content Width",
      panel: ElementorPanel.SiteSettings,
      selectors: ["button:has-text('Layout')", ":has-text('Content Width')"],
      whatItIs: "Maximum content width applied site-wide.",
      whenToUse: "Widen or narrow the global reading measure.",
      howTo: ["Open Site Settings.", "Adjust Content Width.", "Check desktop and mobile."],
      precondition: "Open the main menu, then Site Settings.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "site-typography",
      label: "Global Fonts",
      panel: ElementorPanel.SiteSettings,
      selectors: ["button:has-text('Typography')", ":has-text('Body Typography')"],
      whatItIs: "Default fonts for body text and headings everywhere.",
      whenToUse: "Apply a new brand typeface across the site in one place.",
      howTo: ["Open Site Settings.", "Set Body and Heading fonts.", "Publish."],
      precondition: "Open the main menu, then Site Settings.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "site-lightbox",
      label: "Lightbox",
      panel: ElementorPanel.SiteSettings,
      selectors: ["button:has-text('Lightbox')", ":has-text('Image Lightbox')"],
      whatItIs: "Global on/off switch for image pop-up overlays.",
      whenToUse: "Stop images from opening in pop-ups, or re-enable them.",
      howTo: ["Open Site Settings.", "Toggle the Lightbox switch."],
      precondition: "Open the main menu, then Site Settings.",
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

export const verifySiteIdentity = (page: UsagePage) => check(page, "site-identity");
export const verifySiteLayoutWidth = (page: UsagePage) => check(page, "site-layout-width");
export const verifySiteTypography = (page: UsagePage) => check(page, "site-typography");
export const verifySiteLightbox = (page: UsagePage) => check(page, "site-lightbox");

export async function verifyAll(page: UsagePage): Promise<UsageStepResult[]> {
  return runUsageStep(`${ID}:verify-all`, async () => {
    const results: UsageStepResult[] = [];
    for (const option of SUBSECTION.options) results.push(await check(page, option.id));
    const missing = results.filter((r) => !r.found).map((r) => r.optionId);
    logUsage(`${ID}:verify-all`, `${results.length - missing.length}/${results.length} present${missing.length ? `; missing: ${missing.join(", ")}` : ""}`);
    return results;
  });
}
