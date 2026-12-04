import type { PlanStep } from "../../ai/planner";

/**
 * Shared shape for optional, capability-gated admin screens.
 *
 * Optional modules document screens that only exist on some sites (a
 * catalogue, a cache tool, a backup plugin). They use the generic capture
 * path: navigate to the admin URL, box one control, photograph the viewport.
 */
export interface AdminScreenSpec {
  /** Stable id prefix, e.g. "opt-ecom-products". */
  id: string;
  /** Short step title used in the plan and as the chapter heading. */
  title: string;
  /** Reader-facing sentence describing what to do on this screen. */
  instruction: string;
  /** Admin-relative URL, e.g. "edit.php?post_type=product". */
  urlPath: string;
  /** Curated DOM selector(s), comma-separated in priority order; falls back to Vision AI if absent. */
  highlightSelector: string;
  /** Label for the red box. */
  label: string;
  /** Callout shown under the figure. */
  calloutNote?: string;
  /** Optional action ("click" skips same-URL dedupe for multi-part screens like Add Product). */
  action?: "navigate" | "click";
}

export function buildAdminScreenStep(
  spec: AdminScreenSpec,
  sectionTitle: string,
  stepNumber: number,
  optionalModule: string,
): PlanStep {
  return {
    id: spec.id,
    stepNumber,
    sectionTitle,
    title: spec.title,
    instruction: spec.instruction,
    urlPath: spec.urlPath,
    action: spec.action ?? "navigate",
    highlightSelectors: [spec.highlightSelector],
    labels: [spec.label],
    figureCaption: `Figure ${stepNumber} — ${spec.title}`,
    calloutNote: spec.calloutNote,
    // The curated target is the point of these figures; keep it instead of
    // letting a generic control guess replace it.
    preferPlanHighlights: true,
    optionalModule,
  };
}
