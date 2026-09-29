import { section2 } from "./section-2";
import { section3 } from "./section-3-entry";
import { frontendEntrySection } from "./frontend-entry";
import type { SectionModule } from "./types";
import type { PlanStep } from "../ai/planner";

/** Ordered section registry. Execution, progress and retry all follow this order. */
export const SECTION_REGISTRY: SectionModule[] = [section2, section3, frontendEntrySection];

export function sectionForPlanStep(step: PlanStep): SectionModule | undefined {
  return SECTION_REGISTRY.find((m) => m.ownsPlanStep(step));
}

export function sectionIdForPlanStep(step: PlanStep): string | undefined {
  return sectionForPlanStep(step)?.id;
}
