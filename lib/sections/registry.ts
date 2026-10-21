import { section1 } from "./section-1";
import { section2 } from "./section-2";
import { section3 } from "./section-3-entry";
import { blogSection } from "./section-4-blog";
import { mediaSection } from "./section-5-media";
import { menusSection } from "./section-6-menus";
import { usersSection } from "./section-7-users";
import { settingsSection } from "./section-8-settings";
import { frontendEntrySection } from "./frontend-entry";
import { el1Section } from "./section-3-elementor-1";
import { el2Section } from "./section-3-elementor-2";
import { el3Section } from "./section-3-elementor-3";
import { el4Section } from "./section-3-elementor-4";
import { el5Section } from "./section-3-elementor-5";
import { el6Section } from "./section-3-elementor-6";
import { el7Section } from "./section-3-elementor-7";
import { el8Section } from "./section-3-elementor-8";
import { el9Section } from "./section-3-elementor-9";
import { el10Section } from "./section-3-elementor-10";
import { el11Section } from "./section-3-elementor-11";
import type { SectionModule } from "./types";
import { elementorTasksExtra } from "./types";
import type { PlanStep } from "../ai/planner";

/** Ordered section registry. Execution, progress and retry all follow this order. */
const BASE_SECTIONS: SectionModule[] = [
  section1,
  section2,
  section3,
  frontendEntrySection,
  el1Section,
  el2Section,
  blogSection,
  mediaSection,
  menusSection,
  usersSection,
  settingsSection,
];

const EXTRA_SECTIONS: SectionModule[] = [
  el3Section,
  el4Section,
  el5Section,
  el6Section,
  el7Section,
  el8Section,
  el9Section,
  el10Section,
  el11Section,
];

export const SECTION_REGISTRY: SectionModule[] = [
  ...BASE_SECTIONS,
  ...(elementorTasksExtra() ? EXTRA_SECTIONS : []),
];

export function sectionForPlanStep(step: PlanStep): SectionModule | undefined {
  return SECTION_REGISTRY.find((m) => m.ownsPlanStep(step));
}

export function sectionIdForPlanStep(step: PlanStep): string | undefined {
  return sectionForPlanStep(step)?.id;
}
