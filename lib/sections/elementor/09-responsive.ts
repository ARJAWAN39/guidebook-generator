/**
 * 09 - Responsive. Preview scaling and breakpoints beyond device icons.
 * ASSUMED - awaiting screenshot: docs/screenshots/elementor/09-responsive.png
 * (device icons verified in Image 1; preview/breakpoint detail assumed).
 */
import {
  ElementorPanel,
  type EditableOption,
  type ElementorSubsection,
  type UsagePage,
  type UsageStepResult,
} from "./shared/types";
import { locateOption, logUsage, runUsageStep } from "./shared/runner";

const ID = "09-responsive";
const byId = new Map<string, EditableOption>();

function opt(o: EditableOption): EditableOption {
  byId.set(o.id, o);
  return o;
}

export const SUBSECTION: ElementorSubsection = {
  id: ID,
  label: "09 - Responsive",
  description:
    "Responsive work beyond the device icons: scaled preview, custom breakpoints, and per-device visibility. The last check before every Publish.",
  screenshot: "docs/screenshots/elementor/09-responsive.png",
  screenshotVerified: false,
  options: [
    opt({
      id: "preview-scale",
      label: "Preview Scale",
      panel: ElementorPanel.Responsive,
      selectors: [":has-text('Scale')", "[class*='preview-scale']"],
      whatItIs: "Zoom level of the device preview frame.",
      whenToUse: "Fit wide tablet previews on small laptop screens.",
      howTo: ["Enter a device preview.", "Adjust the scale control."],
      precondition: "Click a Tablet or Mobile device icon first.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "breakpoint-settings",
      label: "Breakpoint Settings",
      panel: ElementorPanel.Responsive,
      selectors: [":has-text('Breakpoints')", "button:has-text('Breakpoints')"],
      whatItIs: "Custom pixel widths where layouts switch (tablet/mobile cutoffs).",
      whenToUse: "Developer-only. Wrong values break every page — do not touch.",
      howTo: ["Site Settings → Breakpoints.", "Leave defaults unless instructed."],
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "responsive-hide-widget",
      label: "Hide Widget per Device",
      panel: ElementorPanel.Responsive,
      selectors: [":has-text('Hide On Mobile')", ":has-text('Hide On Tablet')"],
      whatItIs: "Per-widget visibility switches inside device previews.",
      whenToUse: "Hide heavy desktop banners on phones.",
      howTo: ["Enter mobile preview.", "Select the widget.", "Enable Hide On Mobile under Responsive."],
      precondition: "Enter a Tablet or Mobile preview first.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "exit-device-preview",
      label: "Exit to Desktop",
      panel: ElementorPanel.Responsive,
      selectors: ["button[aria-label*='Desktop' i]"],
      whatItIs: "Returns the canvas to full desktop width.",
      whenToUse: "Resume normal editing after responsive checks.",
      howTo: ["Click the desktop monitor icon."],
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

export const verifyPreviewScale = (page: UsagePage) => check(page, "preview-scale");
export const verifyBreakpointSettings = (page: UsagePage) => check(page, "breakpoint-settings");
export const verifyResponsiveHideWidget = (page: UsagePage) => check(page, "responsive-hide-widget");
export const verifyExitDevicePreview = (page: UsagePage) => check(page, "exit-device-preview");

export async function verifyAll(page: UsagePage): Promise<UsageStepResult[]> {
  return runUsageStep(`${ID}:verify-all`, async () => {
    const results: UsageStepResult[] = [];
    for (const option of SUBSECTION.options) results.push(await check(page, option.id));
    const missing = results.filter((r) => !r.found).map((r) => r.optionId);
    logUsage(`${ID}:verify-all`, `${results.length - missing.length}/${results.length} present${missing.length ? `; missing: ${missing.join(", ")}` : ""}`);
    return results;
  });
}
