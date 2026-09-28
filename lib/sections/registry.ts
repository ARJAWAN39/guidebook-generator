import { dashboardSection } from "./dashboard";
import { frontendEntrySection } from "./frontend-entry";
import type { SectionModule } from "./types";
import type { PlanStep } from "../ai/planner";

/** Ordered section registry. Execution, progress and retry all follow this order. */
export const SECTION_REGISTRY: SectionModule[] = [dashboardSection, frontendEntrySection];

export function sectionForPlanStep(step: PlanStep): SectionModule | undefined {
  return SECTION_REGISTRY.find((m) => m.ownsPlanStep(step));
}

export function sectionIdForPlanStep(step: PlanStep): string | undefined {
  return sectionForPlanStep(step)?.id;
}
