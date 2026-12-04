import type { Locator, Page } from "playwright";
import type { PlanStep } from "../ai/planner";
import {
  annotateLoginStep,
  captureLoginScreenshot,
  isLoginStep,
  prepareLoginStep,
  restoreLoginStep,
} from "../sections/section-1";
import {
  isArrivalElementor,
  isEntryMethodA,
  isEntryMethodB,
} from "../sections/section-3-entry";
import { isEl1Step } from "../sections/section-3-elementor-1";
import {
  annotateEl2Step,
  captureEl2Screenshot,
  isEl2Step,
  prepareEl2Step,
  restoreEl2Step,
} from "../sections/section-3-elementor-2";
import {
  annotateBlogStep,
  captureBlogScreenshot,
  isBlogStep,
  prepareBlogStep,
  restoreBlogStep,
} from "../sections/section-4-blog";
import {
  annotateMediaStep,
  captureMediaScreenshot,
  isMediaStep,
  prepareMediaStep,
  restoreMediaStep,
} from "../sections/section-5-media";
import {
  annotateMenusStep,
  captureMenusScreenshot,
  isMenusStep,
  prepareMenusStep,
  restoreMenusStep,
} from "../sections/section-6-menus";
import {
  annotateUsersStep,
  captureUsersScreenshot,
  isUsersStep,
  prepareUsersStep,
  restoreUsersStep,
} from "../sections/section-7-users";
import {
  annotateSettingsStep,
  captureSettingsScreenshot,
  isSettingsStep,
  prepareSettingsStep,
  restoreSettingsStep,
} from "../sections/section-8-settings";
import {
  annotateEl3Step,
  captureEl3Screenshot,
  isEl3Step,
  prepareEl3Step,
  restoreEl3Step,
} from "../sections/section-3-elementor-3";
import {
  annotateEl4Step,
  captureEl4Screenshot,
  isEl4Step,
  prepareEl4Step,
  restoreEl4Step,
} from "../sections/section-3-elementor-4";
import {
  annotateEl5Step,
  captureEl5Screenshot,
  isEl5Step,
  prepareEl5Step,
  restoreEl5Step,
} from "../sections/section-3-elementor-5";
import {
  annotateEl6Step,
  captureEl6Screenshot,
  isEl6Step,
  prepareEl6Step,
  restoreEl6Step,
} from "../sections/section-3-elementor-6";
import {
  annotateEl7Step,
  captureEl7Screenshot,
  isEl7Step,
  prepareEl7Step,
  restoreEl7Step,
} from "../sections/section-3-elementor-7";
import {
  annotateEl8Step,
  captureEl8Screenshot,
  isEl8Step,
  prepareEl8Step,
  restoreEl8Step,
} from "../sections/section-3-elementor-8";
import {
  annotateEl9Step,
  captureEl9Screenshot,
  isEl9Step,
  prepareEl9Step,
  restoreEl9Step,
} from "../sections/section-3-elementor-9";
import {
  annotateEl10Step,
  captureEl10Screenshot,
  isEl10Step,
  prepareEl10Step,
  restoreEl10Step,
} from "../sections/section-3-elementor-10";
import {
  annotateEl11Step,
  captureEl11Screenshot,
  isEl11Step,
  prepareEl11Step,
  restoreEl11Step,
} from "../sections/section-3-elementor-11";
import {
  annotateOptionalModuleStep,
  captureOptionalModuleScreenshot,
  isOptionalModuleStep,
  prepareOptionalModuleStep,
  restoreOptionalModuleStep,
} from "../sections/optional/owner";

/**
 * Section-owned task handlers (el2–el11): prepare → annotate → capture →
 * restore, all implemented in the section file. Runners only dispatch.
 * Single source of truth shared by full scans and single-step recapture —
 * add new section handlers here, never in a runner.
 */
export interface SectionTaskOwner {
  prefix: string;
  owns: (step: PlanStep) => boolean;
  prepare: (page: Page, key: string, step?: PlanStep) => Promise<void>;
  annotate: (page: Page, key: string, step?: PlanStep) => Promise<{ count: number; labels: string[] }>;
  capture: (page: Page, mask?: Locator[]) => Promise<Buffer | null>;
  restore: (page: Page, key: string) => Promise<void>;
}

export const TASK_OWNERS: SectionTaskOwner[] = [
  { prefix: "login-", owns: isLoginStep, prepare: prepareLoginStep, annotate: annotateLoginStep, capture: captureLoginScreenshot, restore: restoreLoginStep },
  { prefix: "blog-", owns: isBlogStep, prepare: prepareBlogStep, annotate: annotateBlogStep, capture: captureBlogScreenshot, restore: restoreBlogStep },
  { prefix: "media-", owns: isMediaStep, prepare: prepareMediaStep, annotate: annotateMediaStep, capture: captureMediaScreenshot, restore: restoreMediaStep },
  { prefix: "menus-", owns: isMenusStep, prepare: prepareMenusStep, annotate: annotateMenusStep, capture: captureMenusScreenshot, restore: restoreMenusStep },
  { prefix: "users-", owns: isUsersStep, prepare: prepareUsersStep, annotate: annotateUsersStep, capture: captureUsersScreenshot, restore: restoreUsersStep },
  { prefix: "settings-", owns: isSettingsStep, prepare: prepareSettingsStep, annotate: annotateSettingsStep, capture: captureSettingsScreenshot, restore: restoreSettingsStep },
  { prefix: "el2-", owns: isEl2Step, prepare: prepareEl2Step, annotate: annotateEl2Step, capture: captureEl2Screenshot, restore: restoreEl2Step },
  { prefix: "el3-", owns: isEl3Step, prepare: prepareEl3Step, annotate: annotateEl3Step, capture: captureEl3Screenshot, restore: restoreEl3Step },
  { prefix: "el4-", owns: isEl4Step, prepare: prepareEl4Step, annotate: annotateEl4Step, capture: captureEl4Screenshot, restore: restoreEl4Step },
  { prefix: "el5-", owns: isEl5Step, prepare: prepareEl5Step, annotate: annotateEl5Step, capture: captureEl5Screenshot, restore: restoreEl5Step },
  { prefix: "el6-", owns: isEl6Step, prepare: prepareEl6Step, annotate: annotateEl6Step, capture: captureEl6Screenshot, restore: restoreEl6Step },
  { prefix: "el7-", owns: isEl7Step, prepare: prepareEl7Step, annotate: annotateEl7Step, capture: captureEl7Screenshot, restore: restoreEl7Step },
  { prefix: "el8-", owns: isEl8Step, prepare: prepareEl8Step, annotate: annotateEl8Step, capture: captureEl8Screenshot, restore: restoreEl8Step },
  { prefix: "el9-", owns: isEl9Step, prepare: prepareEl9Step, annotate: annotateEl9Step, capture: captureEl9Screenshot, restore: restoreEl9Step },
  { prefix: "el10-", owns: isEl10Step, prepare: prepareEl10Step, annotate: annotateEl10Step, capture: captureEl10Screenshot, restore: restoreEl10Step },
  { prefix: "el11-", owns: isEl11Step, prepare: prepareEl11Step, annotate: annotateEl11Step, capture: captureEl11Screenshot, restore: restoreEl11Step },
  // Optional, capability-gated modules land on plugin screens with their own
  // layout; they need their own owner to find a target worth pointing at.
  { prefix: "opt-", owns: isOptionalModuleStep, prepare: prepareOptionalModuleStep, annotate: annotateOptionalModuleStep, capture: captureOptionalModuleScreenshot, restore: restoreOptionalModuleStep },
];

export function taskOwnerFor(step: PlanStep): { owner: SectionTaskOwner; key: string } | null {
  const owner = TASK_OWNERS.find((t) => step.id.startsWith(t.prefix) || t.owns(step));
  if (!owner) return null;
  return { owner, key: step.id.startsWith(owner.prefix) ? step.id.slice(owner.prefix.length) : step.id };
}

export interface StepClassification {
  isEntryMethodAOwned: boolean;
  isArrivalElementorOwned: boolean;
  isEntryMethodBOwned: boolean;
  isEl1Owned: boolean;
  task: { owner: SectionTaskOwner; key: string } | null;
}

/**
 * Which annotator owns a plan step. Same precedence everywhere: entry-A,
 * arrival, entry-B, el1, then section task owners. Both runners use this —
 * never reimplement the chain.
 */
export function classifyStep(step: PlanStep): StepClassification {
  const isEntryMethodAOwned = isEntryMethodA(step);
  const isArrivalElementorOwned = !isEntryMethodAOwned && isArrivalElementor(step);
  const isEntryMethodBOwned =
    !isEntryMethodAOwned && !isArrivalElementorOwned && isEntryMethodB(step);
  const isEl1Owned =
    !isEntryMethodAOwned && !isArrivalElementorOwned && !isEntryMethodBOwned && isEl1Step(step);
  return {
    isEntryMethodAOwned,
    isArrivalElementorOwned,
    isEntryMethodBOwned,
    isEl1Owned,
    task: taskOwnerFor(step),
  };
}
