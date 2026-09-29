/**
 * Elementor usage index (thin). Imports the 12 SUBSECTIONs, exposes them as
 * an ordered array, plus verifyEverything() and groupedOptionIds().
 * No option data or selectors live here — only wiring.
 */
import type {
  ElementorPanel,
  ElementorSubsection,
  UsagePage,
  UsageStepResult,
} from "./elementor/shared/types";
import { logUsage, runUsageStep } from "./elementor/shared/runner";
import { SUBSECTION as s01 } from "./elementor/01-editor-overview";
import { SUBSECTION as s02 } from "./elementor/02-main-menu";
import { SUBSECTION as s03 } from "./elementor/03-site-settings";
import { SUBSECTION as s04 } from "./elementor/04-page-settings";
import { SUBSECTION as s05 } from "./elementor/05-widget-panel";
import { SUBSECTION as s06 } from "./elementor/06-inspector";
import { SUBSECTION as s07 } from "./elementor/07-container-settings";
import { SUBSECTION as s08 } from "./elementor/08-context-menu";
import { SUBSECTION as s09 } from "./elementor/09-responsive";
import { SUBSECTION as s10 } from "./elementor/10-templates";
import { SUBSECTION as s11 } from "./elementor/11-history-navigator";
import { SUBSECTION as s12 } from "./elementor/12-publishing-shortcuts";
import { verifyAll as v01 } from "./elementor/01-editor-overview";
import { verifyAll as v02 } from "./elementor/02-main-menu";
import { verifyAll as v03 } from "./elementor/03-site-settings";
import { verifyAll as v04 } from "./elementor/04-page-settings";
import { verifyAll as v05 } from "./elementor/05-widget-panel";
import { verifyAll as v06 } from "./elementor/06-inspector";
import { verifyAll as v07 } from "./elementor/07-container-settings";
import { verifyAll as v08 } from "./elementor/08-context-menu";
import { verifyAll as v09 } from "./elementor/09-responsive";
import { verifyAll as v10 } from "./elementor/10-templates";
import { verifyAll as v11 } from "./elementor/11-history-navigator";
import { verifyAll as v12 } from "./elementor/12-publishing-shortcuts";

export type { ElementorPanel, ElementorSubsection, UsagePage, UsageStepResult };

/** Ordered subsections 01–12. */
export const SUBSECTIONS: ElementorSubsection[] = [
  s01, s02, s03, s04, s05, s06, s07, s08, s09, s10, s11, s12,
];

const VERIFY_ALL = [v01, v02, v03, v04, v05, v06, v07, v08, v09, v10, v11, v12];

/** Flat list of every option id across all subsections. */
export function allOptionIds(): string[] {
  return SUBSECTIONS.flatMap((s) => s.options.map((o) => o.id));
}

/** Grouped option ids per panel, across all subsections. */
export function groupedOptionIds(): Array<{ panel: ElementorPanel; ids: string[] }> {
  const order: ElementorPanel[] = [];
  const buckets = new Map<ElementorPanel, string[]>();
  for (const sub of SUBSECTIONS) {
    for (const option of sub.options) {
      if (!buckets.has(option.panel)) {
        buckets.set(option.panel, []);
        order.push(option.panel);
      }
      buckets.get(option.panel)?.push(option.id);
    }
  }
  return order.map((panel) => ({ panel, ids: buckets.get(panel) || [] }));
}

/** Verify every subsection in order. Absent controls report "not available". */
export async function verifyEverything(page: UsagePage): Promise<UsageStepResult[]> {
  return runUsageStep("index:verify-everything", async () => {
    const results: UsageStepResult[] = [];
    for (let i = 0; i < SUBSECTIONS.length; i++) {
      try {
        results.push(...(await VERIFY_ALL[i](page)));
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        logUsage("index:verify-everything", `subsection ${SUBSECTIONS[i].id} failed: ${detail}`);
        throw error;
      }
    }
    const present = results.filter((r) => r.found).length;
    logUsage("index:verify-everything", `${present}/${results.length} present across ${SUBSECTIONS.length} subsections`);
    return results;
  });
}
