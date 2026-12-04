import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { CapabilityId } from "./capabilities";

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
 *
 * Guide fields (takes/renderGuide/tocLine/guideTitle/planFilter) let the
 * combined guidebook call the file with zero per-section code elsewhere: to
 * show a section, list its module in FULL_GUIDE_SECTIONS or the test list
 * (lib/sections/guide.ts) and plan, takes, render, and TOC follow it.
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
  /** Guidebook section title, e.g. "2. System Access & WordPress Control Room". */
  guideTitle?: string;
  /** Table-of-contents line(s) for the combined guide. */
  tocLine?: string;
  /** Fixed steps count (e.g. text-only sections); defaults to shots count. */
  fixedStepsCount?: number;
  /**
   * Optional modules are added to the book only when the site has the
   * capability they document. A site without the plugin never sees the
   * chapter: absent tools are omitted, never shown as gaps.
   */
  capability?: CapabilityId;
  /** Include the module when any one of these capabilities is present. */
  capabilities?: CapabilityId[];
  /** Optional modules are dropped (not failed) when a figure is missing. */
  optional?: boolean;
  /** Chapter title without its number; the number is assigned at assembly. */
  chapterTitle?: string;
  /** Chapter number assigned during assembly; core modules keep their own. */
  chapterNumber?: number;
  /** Keep only these planned steps when building the combined plan. */
  planFilter?: (steps: PlanStep[]) => PlanStep[];
  /** Ordered figure takes; each take claims matching executed steps. */
  takes?: GuideTakeSpec[];
  /** Render this section into the combined guidebook. */
  renderGuide?: (
    ctx: GuideRenderContext,
    taken: Record<string, ExecutedStep[]>,
    find: (match: (step: ExecutedStep) => boolean) => ExecutedStep | undefined,
  ) => string;
}

/** Screenshot renderer shared by every section render. */
export type GuideScreenshotRenderer = (
  step?: ExecutedStep,
  captionTitle?: string,
  figureLabel?: string,
) => string;

/** Render context every section render receives. */
export interface GuideRenderContext {
  domain: string;
  cleanUrl: string;
  businessType: string;
  exampleFileStem: string;
  renderScreenshot: GuideScreenshotRenderer;
  missingNote: string;
  /** Capability signals from discovery, for plugin-gated render branches. */
  detectedComponents?: string[];
  adminMenus?: Array<{ title: string; url: string; subItems?: Array<{ title: string; url: string }> }>;
  /** Chapter number for optional modules, assigned during assembly. */
  chapterNumber?: number;
  /** Active 1-based chapter numbers keyed by semantic topic or section id (e.g. publish, users, settings). */
  chapterByKey?: Record<string, number>;
}

/** One ordered figure take within a section. */
export interface GuideTakeSpec {
  /** Key under which taken steps are stored for the section's render. */
  key: string;
  /** Log label for the take. */
  slot: string;
  /** Matcher over executed steps (claimed in take order). */
  match: (step: ExecutedStep) => boolean;
  /** When true, claim every match instead of the first. */
  many?: boolean;
}
