/**
 * 06 - Inspector (Content/Style/Advanced). Editing a selected widget.
 * ASSUMED - awaiting screenshot: docs/screenshots/elementor/06-inspector.png
 */
import {
  ElementorPanel,
  type EditableOption,
  type ElementorSubsection,
  type UsagePage,
  type UsageStepResult,
} from "./shared/types";
import { locateOption, logUsage, runUsageStep } from "./shared/runner";

const ID = "06-inspector";
const byId = new Map<string, EditableOption>();

function opt(o: EditableOption): EditableOption {
  byId.set(o.id, o);
  return o;
}

const NEEDS_WIDGET = "Select any widget on the canvas first.";

export const SUBSECTION: ElementorSubsection = {
  id: ID,
  label: "06 - Inspector (Content/Style/Advanced)",
  description:
    "The inspector edits whatever is selected: Content tab for text and links, Style tab for look, Advanced tab for motion, positioning, and visibility.",
  screenshot: "docs/screenshots/elementor/06-inspector.png",
  screenshotVerified: false,
  options: [
    opt({
      id: "inspector-content-fields",
      label: "Content Fields",
      panel: ElementorPanel.InspectorTabs,
      selectors: [".elementor-controls", "#elementor-panel-page-editor"],
      whatItIs: "Text boxes, link pickers, and media buttons of the selected widget.",
      whenToUse: "Change wording, destinations, and images.",
      howTo: ["Select the widget.", "Edit fields under the Content tab."],
      precondition: NEEDS_WIDGET,
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "inspector-style-controls",
      label: "Style Controls",
      panel: ElementorPanel.InspectorTabs,
      selectors: [".elementor-tab-control-style"],
      whatItIs: "Colors, typography, spacing, borders, and shadows.",
      whenToUse: "Match brand styling on one widget.",
      howTo: ["Select the widget.", "Open the Style tab.", "Adjust the control groups."],
      precondition: NEEDS_WIDGET,
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "tab-advanced",
      label: "Advanced Tab",
      panel: ElementorPanel.InspectorTabs,
      selectors: [".elementor-tab-control-advanced"],
      whatItIs: "Layout, motion effects, responsive visibility, and custom CSS.",
      whenToUse: "Fine-tune positioning or hide a widget on phones.",
      howTo: ["Select the widget.", "Open the Advanced tab.", "Expand Motion Effects or Responsive."],
      precondition: NEEDS_WIDGET,
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "motion-effects",
      label: "Motion Effects",
      panel: ElementorPanel.InspectorTabs,
      selectors: [":has-text('Motion Effects')"],
      whatItIs: "Scroll animations: entrance, parallax, sticky, mouse effects.",
      whenToUse: "Animate hero content on scroll. Subtle is professional.",
      howTo: ["Select the widget.", "Advanced tab → Motion Effects.", "Pick an entrance animation."],
      precondition: NEEDS_WIDGET,
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "responsive-visibility",
      label: "Responsive Visibility",
      panel: ElementorPanel.InspectorTabs,
      selectors: [":has-text('Responsive')"],
      whatItIs: "Per-widget show/hide switches for desktop, tablet, mobile.",
      whenToUse: "Hide heavy desktop-only blocks on phones.",
      howTo: ["Select the widget.", "Advanced tab → Responsive.", "Toggle Hide On Mobile/Tablet/Desktop."],
      precondition: NEEDS_WIDGET,
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "custom-css",
      label: "Custom CSS",
      panel: ElementorPanel.InspectorTabs,
      selectors: [":has-text('Custom CSS')"],
      whatItIs: "Freeform CSS scoped to the selected widget.",
      whenToUse: "Developer-only escape hatch. Content managers: do not touch.",
      howTo: ["Select the widget.", "Advanced tab → Custom CSS."],
      precondition: NEEDS_WIDGET,
      requiresPro: true,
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

export const verifyInspectorContentFields = (page: UsagePage) => check(page, "inspector-content-fields");
export const verifyInspectorStyleControls = (page: UsagePage) => check(page, "inspector-style-controls");
export const verifyTabAdvanced = (page: UsagePage) => check(page, "tab-advanced");
export const verifyMotionEffects = (page: UsagePage) => check(page, "motion-effects");
export const verifyResponsiveVisibility = (page: UsagePage) => check(page, "responsive-visibility");
export const verifyCustomCss = (page: UsagePage) => check(page, "custom-css");

export async function verifyAll(page: UsagePage): Promise<UsageStepResult[]> {
  return runUsageStep(`${ID}:verify-all`, async () => {
    const results: UsageStepResult[] = [];
    for (const option of SUBSECTION.options) results.push(await check(page, option.id));
    const missing = results.filter((r) => !r.found).map((r) => r.optionId);
    logUsage(`${ID}:verify-all`, `${results.length - missing.length}/${results.length} present${missing.length ? `; missing: ${missing.join(", ")}` : ""}`);
    return results;
  });
}
