import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";

/** Public homepage origin — siteUrl is stored with /wp-admin, which would land on the dashboard. */
export function publicSiteOrigin(siteUrl: string): string {
  try {
    return new URL(siteUrl).origin;
  } catch {
    return siteUrl.replace(/\/wp-admin\/?$/, "").replace(/\/+$/, "") || siteUrl;
  }
}

/**
 * Freeze gate for editing-task sections el3–el9. Default off: scans run
 * entry, elementor-1 and elementor-2 only. Set ELEMENTOR_TASKS_EXTRA=1
 * (web + worker env, then restart) to enable.
 */
export function elementorTasksExtra(): boolean {
  return process.env.ELEMENTOR_TASKS_EXTRA === "1";
}

/**
 * A section module owns everything about one guidebook section in a single
 * place: how its plan steps are built (selectors + labels), how its executed
 * steps are recognised, and which section id progress/retry checkpoints use.
 *
 * Nothing outside the module may regex-match these steps for another section,
 * so labels and descriptions can never fall into the wrong screenshot section.
 */
export interface SectionModule {
  /** Stable id used in progress checkpoints, e.g. "dashboard". */
  id: string;
  /** Human title shown in the UI progress bar. */
  title: string;
  /** Build this section's plan steps. Returns steps + next free step index. */
  buildSteps(
    ctx: SiteDiscoveryContext,
    startIndex: number,
  ): { steps: PlanStep[]; nextIndex: number };
  /** True when a plan step belongs to this section (identity fields only). */
  ownsPlanStep(step: PlanStep): boolean;
  /**
   * Find this section's executed step among candidates, skipping used ids.
   * Returns undefined when the section has no usable evidence.
   */
  findExecutedStep(
    steps: ExecutedStep[],
    usedIds: Set<string>,
  ): ExecutedStep | undefined;
}
