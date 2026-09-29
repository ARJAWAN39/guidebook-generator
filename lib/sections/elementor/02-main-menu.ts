/**
 * 02 - Main Menu. Options inside the Elementor logo menu (top-left).
 * ASSUMED - awaiting screenshot: docs/screenshots/elementor/02-main-menu.png
 */
import {
  ElementorPanel,
  type EditableOption,
  type ElementorSubsection,
  type UsagePage,
  type UsageStepResult,
} from "./shared/types";
import { locateOption, logUsage, runUsageStep } from "./shared/runner";

const ID = "02-main-menu";
const byId = new Map<string, EditableOption>();

function opt(o: EditableOption): EditableOption {
  byId.set(o.id, o);
  return o;
}

export const SUBSECTION: ElementorSubsection = {
  id: ID,
  label: "02 - Main Menu",
  description:
    "The Elementor logo menu is the exit door and the gateway to site-wide areas (Site Settings, Theme Builder). Open it to leave the editor or configure the whole site.",
  screenshot: "docs/screenshots/elementor/02-main-menu.png",
  screenshotVerified: false,
  options: [
    opt({
      id: "menu-site-settings",
      label: "Site Settings Link",
      panel: ElementorPanel.EditorMenu,
      selectors: ["button:has-text('Site Settings')", "a:has-text('Site Settings')"],
      whatItIs: "Menu entry opening global site settings (identity, layout, lightbox).",
      whenToUse: "Change anything affecting the whole website, not one page.",
      howTo: ["Open the main menu.", "Click Site Settings."],
      precondition: "Click the Elementor logo top-left first.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "menu-theme-builder",
      label: "Theme Builder Link",
      panel: ElementorPanel.EditorMenu,
      selectors: ["button:has-text('Theme Builder')", "a:has-text('Theme Builder')"],
      whatItIs: "Menu entry opening headers, footers, and archive templates.",
      whenToUse: "Edit parts shared across all pages. Handle with care.",
      howTo: ["Open the main menu.", "Click Theme Builder."],
      precondition: "Click the Elementor logo top-left first.",
      requiresPro: true,
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "menu-user-preferences",
      label: "User Preferences",
      panel: ElementorPanel.EditorMenu,
      selectors: ["button:has-text('Preferences')", "button:has-text('User Preferences')"],
      whatItIs: "Personal editor preferences (panel width, edit handle display).",
      whenToUse: "Make the editor comfortable; affects only your own account.",
      howTo: ["Open the main menu.", "Click Preferences.", "Adjust and close."],
      precondition: "Click the Elementor logo top-left first.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "menu-keyboard-shortcuts",
      label: "Keyboard Shortcuts List",
      panel: ElementorPanel.EditorMenu,
      selectors: ["button:has-text('Keyboard Shortcuts')", "button:has-text('Shortcuts')"],
      whatItIs: "Cheat sheet of editor hotkeys.",
      whenToUse: "Learn faster editing (undo, finder, save).",
      howTo: ["Open the main menu.", "Click Keyboard Shortcuts."],
      precondition: "Click the Elementor logo top-left first.",
      source: "assumed-awaiting-screenshot",
    }),
    opt({
      id: "menu-exit-dashboard",
      label: "Exit to Dashboard",
      panel: ElementorPanel.EditorMenu,
      selectors: ["button:has-text('Exit to Dashboard')", "a:has-text('Exit to Dashboard')", "button:has-text('Back to WordPress')"],
      whatItIs: "Leaves the editor back to wp-admin (prompts to save first).",
      whenToUse: "Finished editing and want the WordPress dashboard.",
      howTo: ["Open the main menu.", "Click Exit to Dashboard.", "Save if prompted."],
      precondition: "Click the Elementor logo top-left first.",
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

export const verifyMenuSiteSettings = (page: UsagePage) => check(page, "menu-site-settings");
export const verifyMenuThemeBuilder = (page: UsagePage) => check(page, "menu-theme-builder");
export const verifyMenuUserPreferences = (page: UsagePage) => check(page, "menu-user-preferences");
export const verifyMenuKeyboardShortcuts = (page: UsagePage) => check(page, "menu-keyboard-shortcuts");
export const verifyMenuExitDashboard = (page: UsagePage) => check(page, "menu-exit-dashboard");

export async function verifyAll(page: UsagePage): Promise<UsageStepResult[]> {
  return runUsageStep(`${ID}:verify-all`, async () => {
    const results: UsageStepResult[] = [];
    for (const option of SUBSECTION.options) results.push(await check(page, option.id));
    const missing = results.filter((r) => !r.found).map((r) => r.optionId);
    logUsage(`${ID}:verify-all`, `${results.length - missing.length}/${results.length} present${missing.length ? `; missing: ${missing.join(", ")}` : ""}`);
    return results;
  });
}
