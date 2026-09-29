/**
 * 10 - Templates. Saved designs: insert, save, import/export, Theme Builder.
 * ASSUMED - awaiting screenshot: docs/screenshots/elementor/10-templates.png
 */
import {
  ElementorPanel,
  type EditableOption,
  type ElementorSubsection,
  type UsagePage,
  type UsageStepResult,
} from "./shared/types";
import { locateOption, logUsage, runUsageStep } from "./shared/runner";

const ID = "10-templates";
const byId = new Map<string, EditableOption>();

function opt(o: EditableOption): EditableOption {
  byId.set(o.id, o);
  return o;
}

export const SUBSECTION: ElementorSubsection = {
  id: ID,
  label: "10 - Templates",
  description:
    "Templates reuse designs: insert saved blocks, save your own, import/export kits, and manage Theme Builder parts. Shared parts affect many pages — confirm scope first.",
  screenshot: "docs/screenshots/elementor/10-templates.png",
  screenshotVerified: false,
  options: [
    opt({
      id: "template-add-new",
      label: "Add Template Button",
      panel: ElementorPanel.Templates,
      selectors: ["button:has-text('Add Template')", "[aria-label*='Add Template' i]"],
      whatItIs: "Library opener for inserting saved sections and pages.",
      whenToUse: "Reuse an approved design instead of rebuilding.",
      howTo: ["Click the folder icon on canvas.", "Pick My Templates.", "Click Insert."],
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "template-library-tabs",
      label: "Library Tabs",
      panel: ElementorPanel.Templates,
      selectors: [":has-text('My Templates')", ":has-text('Elementor Library')"],
      whatItIs: "Tabs splitting your saved designs from Elementor's kit library.",
      whenToUse: "Choose between house designs and starter kits.",
      howTo: ["Open the library.", "Switch My Templates / Elementor Library tabs."],
      precondition: "Open the template library first.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "template-import-export",
      label: "Import / Export Kit",
      panel: ElementorPanel.Templates,
      selectors: ["button:has-text('Import')", "button:has-text('Export')"],
      whatItIs: "Download or upload whole design kits as files.",
      whenToUse: "Move designs between staging and live with developer approval.",
      howTo: ["Open the library tools menu.", "Export to file, or import one."],
      precondition: "Open the template library first.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "theme-builder-entry",
      label: "Theme Builder Entry",
      panel: ElementorPanel.Templates,
      selectors: ["button:has-text('Theme Builder')", "a:has-text('Theme Builder')"],
      whatItIs: "Entry to headers, footers, archive, and single-post templates.",
      whenToUse: "Developer-only area: one edit here changes the entire site.",
      howTo: ["Open via the main menu.", "Do not edit without approval."],
      requiresPro: true,
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "template-preview-insert",
      label: "Template Preview & Insert",
      panel: ElementorPanel.Templates,
      selectors: ["button:has-text('Insert')", "button:has-text('Preview')"],
      whatItIs: "Preview a template, then place it on the canvas.",
      whenToUse: "Check a saved block looks right before inserting.",
      howTo: ["Hover a template.", "Click Preview.", "Click Insert to place it."],
      precondition: "Open the template library first.",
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

export const verifyTemplateAddNew = (page: UsagePage) => check(page, "template-add-new");
export const verifyTemplateLibraryTabs = (page: UsagePage) => check(page, "template-library-tabs");
export const verifyTemplateImportExport = (page: UsagePage) => check(page, "template-import-export");
export const verifyThemeBuilderEntry = (page: UsagePage) => check(page, "theme-builder-entry");
export const verifyTemplatePreviewInsert = (page: UsagePage) => check(page, "template-preview-insert");

export async function verifyAll(page: UsagePage): Promise<UsageStepResult[]> {
  return runUsageStep(`${ID}:verify-all`, async () => {
    const results: UsageStepResult[] = [];
    for (const option of SUBSECTION.options) results.push(await check(page, option.id));
    const missing = results.filter((r) => !r.found).map((r) => r.optionId);
    logUsage(`${ID}:verify-all`, `${results.length - missing.length}/${results.length} present${missing.length ? `; missing: ${missing.join(", ")}` : ""}`);
    return results;
  });
}
