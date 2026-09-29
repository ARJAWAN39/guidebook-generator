/**
 * 11 - History and Navigator. Undo, revisions, and structural navigation.
 * ASSUMED - awaiting screenshot: docs/screenshots/elementor/11-history-navigator.png
 * (panel open state verified in Image 1; revision tabs assumed).
 */
import {
  ElementorPanel,
  type EditableOption,
  type ElementorSubsection,
  type UsagePage,
  type UsageStepResult,
} from "./shared/types";
import { locateOption, logUsage, runUsageStep } from "./shared/runner";

const ID = "11-history-navigator";
const byId = new Map<string, EditableOption>();

function opt(o: EditableOption): EditableOption {
  byId.set(o.id, o);
  return o;
}

export const SUBSECTION: ElementorSubsection = {
  id: ID,
  label: "11 - History and Navigator",
  description:
    "Safety net and map: History undoes anything, Revisions restores saved versions, Navigator selects anything. Learn these three and editing becomes fearless.",
  screenshot: "docs/screenshots/elementor/11-history-navigator.png",
  screenshotVerified: false,
  options: [
    opt({
      id: "history-actions-tab",
      label: "Actions Tab",
      panel: ElementorPanel.History,
      selectors: [":has-text('Actions')", "button:has-text('Actions')"],
      whatItIs: "Step-by-step list of this session's edits.",
      whenToUse: "Step back one or several edits.",
      howTo: ["Open History.", "Click any earlier action to jump back to it."],
      precondition: "Click the History clock icon first.",
      source: "image-1",
    }),
    opt({
      id: "history-revisions-tab",
      label: "Revisions Tab",
      panel: ElementorPanel.History,
      selectors: [":has-text('Revisions')", "button:has-text('Revisions')"],
      whatItIs: "Saved snapshots of the page across days.",
      whenToUse: "Restore last week's version after a bad edit day.",
      howTo: ["Open History.", "Switch to the Revisions tab.", "Pick a snapshot to restore."],
      precondition: "Click the History clock icon first.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "history-autosave",
      label: "Autosave Indicator",
      panel: ElementorPanel.History,
      selectors: [":has-text('Autosave')", ":has-text('Auto-save')"],
      whatItIs: "Marker showing Elementor auto-saved your work.",
      whenToUse: "Confirm nothing is lost after a browser crash.",
      howTo: ["Open History.", "Look for the Autosave entry."],
      precondition: "Click the History clock icon first.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "revision-restore",
      label: "Restore Revision",
      panel: ElementorPanel.History,
      selectors: ["button:has-text('Restore')", "button:has-text('Apply')"],
      whatItIs: "Button applying the selected snapshot.",
      whenToUse: "Commit to going back to an earlier version.",
      howTo: ["Pick a revision.", "Click Restore.", "Publish to keep it."],
      precondition: "Open History, Revisions tab, and select a snapshot.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "navigator-search",
      label: "Navigator Search",
      panel: ElementorPanel.Navigator,
      selectors: ["#elementor-navigator input[type='search']", "#elementor-navigator input[placeholder*='Search' i]"],
      whatItIs: "Filter box inside the Structure panel.",
      whenToUse: "Find one widget on a 50-section page.",
      howTo: ["Open the Structure panel.", "Type the widget name.", "Click the match."],
      precondition: "Open the Structure panel first.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "navigator-locate",
      label: "Locate on Canvas",
      panel: ElementorPanel.Navigator,
      selectors: ["#elementor-navigator .elementor-navigator__element", ".elementor-navigator__element"],
      whatItIs: "Clicking a tree row flashes and selects the canvas element.",
      whenToUse: "Find where a listed Container actually sits on the page.",
      howTo: ["Open the Structure panel.", "Click any row.", "Canvas jumps to it."],
      precondition: "Open the Structure panel first.",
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

export const verifyHistoryActionsTab = (page: UsagePage) => check(page, "history-actions-tab");
export const verifyHistoryRevisionsTab = (page: UsagePage) => check(page, "history-revisions-tab");
export const verifyHistoryAutosave = (page: UsagePage) => check(page, "history-autosave");
export const verifyRevisionRestore = (page: UsagePage) => check(page, "revision-restore");
export const verifyNavigatorSearch = (page: UsagePage) => check(page, "navigator-search");
export const verifyNavigatorLocate = (page: UsagePage) => check(page, "navigator-locate");

export async function verifyAll(page: UsagePage): Promise<UsageStepResult[]> {
  return runUsageStep(`${ID}:verify-all`, async () => {
    const results: UsageStepResult[] = [];
    for (const option of SUBSECTION.options) results.push(await check(page, option.id));
    const missing = results.filter((r) => !r.found).map((r) => r.optionId);
    logUsage(`${ID}:verify-all`, `${results.length - missing.length}/${results.length} present${missing.length ? `; missing: ${missing.join(", ")}` : ""}`);
    return results;
  });
}
