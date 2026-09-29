/**
 * 12 - Publishing and Shortcuts. Going live safely plus keyboard speed.
 * ASSUMED - awaiting screenshot: docs/screenshots/elementor/12-publishing-shortcuts.png
 * (Publish button verified in Image 1; flow states and shortcuts assumed).
 */
import {
  ElementorPanel,
  type EditableOption,
  type ElementorSubsection,
  type UsagePage,
  type UsageStepResult,
} from "./shared/types";
import { locateOption, logUsage, runUsageStep } from "./shared/runner";

const ID = "12-publishing-shortcuts";
const byId = new Map<string, EditableOption>();

function opt(o: EditableOption): EditableOption {
  byId.set(o.id, o);
  return o;
}

export const SUBSECTION: ElementorSubsection = {
  id: ID,
  label: "12 - Publishing and Shortcuts",
  description:
    "Going live without fear: publish states, draft saving, live verification, and the keyboard shortcuts that make daily editing fast.",
  screenshot: "docs/screenshots/elementor/12-publishing-shortcuts.png",
  screenshotVerified: false,
  options: [
    opt({
      id: "publish-flow-state",
      label: "Publish vs Update State",
      panel: ElementorPanel.Publishing,
      selectors: ["button:has-text('Publish')", "button:has-text('Update')"],
      whatItIs: "The green button reads Publish on drafts and Update on live pages.",
      whenToUse: "Know whether clicking goes live first-time or refreshes live content.",
      howTo: ["Read the button label before clicking."],
      source: "image-1",
    }),
    opt({
      id: "save-draft-option",
      label: "Save Draft",
      panel: ElementorPanel.Publishing,
      selectors: ["button:has-text('Save Draft')", ":has-text('Save Draft')"],
      whatItIs: "Saves work without publishing.",
      whenToUse: "Stop mid-edit and continue tomorrow.",
      howTo: ["Click the purple arrow by Publish.", "Pick Save Draft."],
      precondition: "Click the purple publish-settings arrow first.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "view-live-page",
      label: "View Live Page",
      panel: ElementorPanel.Publishing,
      selectors: ["a:has-text('View Page')", "button:has-text('View Page')", ":has-text('View Page')"],
      whatItIs: "Link opening the published page after saving.",
      whenToUse: "Verify the live result immediately after Update.",
      howTo: ["Publish.", "Click View Page.", "Check in an Incognito window too."],
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "finder-command-e",
      label: "Finder (Cmd/Ctrl+E)",
      panel: ElementorPanel.Shortcuts,
      selectors: ["#elementor-finder", ":has-text('Finder')"],
      whatItIs: "Command-palette search across pages, settings, and actions.",
      whenToUse: "Jump anywhere in seconds without menus.",
      howTo: ["Press Cmd+E (Mac) or Ctrl+E (Windows).", "Type and hit Enter."],
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "shortcuts-save",
      label: "Save Shortcut (Ctrl+S)",
      panel: ElementorPanel.Shortcuts,
      selectors: ["body"],
      whatItIs: "Keyboard save: Ctrl+S (Windows) or Cmd+S (Mac).",
      whenToUse: "Save constantly while editing, like any document.",
      howTo: ["Press Ctrl+S / Cmd+S inside the editor."],
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "shortcuts-undo-redo",
      label: "Undo / Redo (Ctrl+Z / Shift+Ctrl+Z)",
      panel: ElementorPanel.Shortcuts,
      selectors: ["body"],
      whatItIs: "Instant undo and redo without opening History.",
      whenToUse: "Fix the last action the second it happens.",
      howTo: ["Press Ctrl+Z to undo.", "Press Shift+Ctrl+Z to redo."],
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

export const verifyPublishFlowState = (page: UsagePage) => check(page, "publish-flow-state");
export const verifySaveDraftOption = (page: UsagePage) => check(page, "save-draft-option");
export const verifyViewLivePage = (page: UsagePage) => check(page, "view-live-page");
export const verifyFinderCommandE = (page: UsagePage) => check(page, "finder-command-e");
export const verifyShortcutsSave = (page: UsagePage) => check(page, "shortcuts-save");
export const verifyShortcutsUndoRedo = (page: UsagePage) => check(page, "shortcuts-undo-redo");

export async function verifyAll(page: UsagePage): Promise<UsageStepResult[]> {
  return runUsageStep(`${ID}:verify-all`, async () => {
    const results: UsageStepResult[] = [];
    for (const option of SUBSECTION.options) results.push(await check(page, option.id));
    const missing = results.filter((r) => !r.found).map((r) => r.optionId);
    logUsage(`${ID}:verify-all`, `${results.length - missing.length}/${results.length} present${missing.length ? `; missing: ${missing.join(", ")}` : ""}`);
    return results;
  });
}
