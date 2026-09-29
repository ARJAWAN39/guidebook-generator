/**
 * 08 - Context Menu. Right-click actions on canvas elements.
 * ASSUMED - awaiting screenshot: docs/screenshots/elementor/08-context-menu.png
 */
import {
  ElementorPanel,
  type EditableOption,
  type ElementorSubsection,
  type UsagePage,
  type UsageStepResult,
} from "./shared/types";
import { locateOption, logUsage, runUsageStep } from "./shared/runner";

const ID = "08-context-menu";
const byId = new Map<string, EditableOption>();

function opt(o: EditableOption): EditableOption {
  byId.set(o.id, o);
  return o;
}

const NEEDS_RIGHT_CLICK = "Right-click a widget, column, or section handle on the canvas first.";

export const SUBSECTION: ElementorSubsection = {
  id: ID,
  label: "08 - Context Menu",
  description:
    "Right-clicking anything on the canvas opens the power menu: edit, duplicate, copy/paste across pages, save as template, or delete.",
  screenshot: "docs/screenshots/elementor/08-context-menu.png",
  screenshotVerified: false,
  options: [
    opt({
      id: "ctx-edit",
      label: "Edit",
      panel: ElementorPanel.ContextMenu,
      selectors: [".elementor-context-menu:has-text('Edit')", ":has-text('Edit')"],
      whatItIs: "Opens the selected element in the side panel.",
      whenToUse: "Fastest path to a widget's settings.",
      howTo: ["Right-click the element.", "Click Edit."],
      precondition: NEEDS_RIGHT_CLICK,
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "ctx-duplicate",
      label: "Duplicate",
      panel: ElementorPanel.ContextMenu,
      selectors: [":has-text('Duplicate')"],
      whatItIs: "Clones the element in place.",
      whenToUse: "Repeat a styled block without rebuilding it.",
      howTo: ["Right-click the element.", "Click Duplicate.", "Edit the copy."],
      precondition: NEEDS_RIGHT_CLICK,
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "ctx-copy-paste",
      label: "Copy / Paste",
      panel: ElementorPanel.ContextMenu,
      selectors: [":has-text('Copy')"],
      whatItIs: "Copies an element to paste on this or another page.",
      whenToUse: "Reuse a section across pages.",
      howTo: ["Right-click → Copy.", "Open the target page.", "Right-click canvas → Paste."],
      precondition: NEEDS_RIGHT_CLICK,
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "ctx-save-template",
      label: "Save as Template",
      panel: ElementorPanel.ContextMenu,
      selectors: [":has-text('Save as Template')"],
      whatItIs: "Stores the element in My Templates for reuse.",
      whenToUse: "Standard blocks (CTAs, headers) used on many pages.",
      howTo: ["Right-click → Save as Template.", "Name it clearly."],
      precondition: NEEDS_RIGHT_CLICK,
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "ctx-delete",
      label: "Delete",
      panel: ElementorPanel.ContextMenu,
      selectors: [":has-text('Delete')"],
      whatItIs: "Removes the element (recoverable via History).",
      whenToUse: "Drop unwanted blocks. Panic-free: History can restore.",
      howTo: ["Right-click → Delete.", "Use History clock if it was a mistake."],
      precondition: NEEDS_RIGHT_CLICK,
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "ctx-navigator-open",
      label: "Navigator",
      panel: ElementorPanel.ContextMenu,
      selectors: [":has-text('Navigator')"],
      whatItIs: "Opens the Structure panel from the canvas.",
      whenToUse: "Lost inside nested containers.",
      howTo: ["Right-click → Navigator."],
      precondition: NEEDS_RIGHT_CLICK,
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

export const verifyCtxEdit = (page: UsagePage) => check(page, "ctx-edit");
export const verifyCtxDuplicate = (page: UsagePage) => check(page, "ctx-duplicate");
export const verifyCtxCopyPaste = (page: UsagePage) => check(page, "ctx-copy-paste");
export const verifyCtxSaveTemplate = (page: UsagePage) => check(page, "ctx-save-template");
export const verifyCtxDelete = (page: UsagePage) => check(page, "ctx-delete");
export const verifyCtxNavigatorOpen = (page: UsagePage) => check(page, "ctx-navigator-open");

export async function verifyAll(page: UsagePage): Promise<UsageStepResult[]> {
  return runUsageStep(`${ID}:verify-all`, async () => {
    const results: UsageStepResult[] = [];
    for (const option of SUBSECTION.options) results.push(await check(page, option.id));
    const missing = results.filter((r) => !r.found).map((r) => r.optionId);
    logUsage(`${ID}:verify-all`, `${results.length - missing.length}/${results.length} present${missing.length ? `; missing: ${missing.join(", ")}` : ""}`);
    return results;
  });
}
