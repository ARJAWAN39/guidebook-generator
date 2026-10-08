import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import { section2, renderControlRoomSection } from "./section-2";
import { renderWelcomeSection } from "./section-1";
import {
  section3,
  isArrivalElementor,
  isEntryMethodA,
  isEntryMethodB,
  findArrivalElementorExecutedStep,
  renderArrivalElementor,
  renderEntryMethodA,
  renderEntryMethodB,
} from "./section-3-entry";
import { buildEl1Steps, isEl1Step, renderEditorOverview } from "./section-3-elementor-1";
import { buildEl10Steps, isEl10Step, renderWidgetsPanel } from "./section-3-elementor-10";
import { buildEl2Steps, isEl2Step, renderNavigatorSection } from "./section-3-elementor-2";
import { buildEl11Steps, isEl11Step, renderResponsiveSwitcher } from "./section-3-elementor-11";

/**
 * Single source of truth for the guide: one ordered list drives the scan
 * plan (via planGuideSteps), the figure takes + renders (via claimGuideSteps
 * and the per-entry render closures), and the table of contents. Showing a
 * section file = one entry here; nothing else needs to change.
 */

export type RenderScreenshot = (
  step?: ExecutedStep,
  captionTitle?: string,
  figureLabel?: string,
) => string;

export interface GuideRenderContext {
  domain: string;
  cleanUrl: string;
  businessType: string;
  exampleFileStem: string;
  renderScreenshot: RenderScreenshot;
  missingNote: string;
}

export interface TakeSpec {
  /** Key under which taken steps are stored for the entry's render. */
  key: string;
  /** Log label for the take. */
  slot: string;
  /** Matcher over executed steps (claimed in take order). */
  match: (step: ExecutedStep) => boolean;
  /** When true, claim every match instead of the first. */
  many?: boolean;
}

export interface GuideSection {
  id: string;
  sectionTitle: string;
  tocLine: string;
  fixedStepsCount?: number;
  buildSteps: (ctx: SiteDiscoveryContext, startIndex: number) => { steps: PlanStep[]; nextIndex: number };
  planFilter?: (steps: PlanStep[]) => PlanStep[];
  takes: TakeSpec[];
  render: (
    ctx: GuideRenderContext,
    taken: Record<string, ExecutedStep[]>,
    find: (match: (step: ExecutedStep) => boolean) => ExecutedStep | undefined,
  ) => string;
}

function fullHaystack(step: ExecutedStep): string {
  const identity = `${step.step.urlPath} ${step.currentUrl || ""} ${step.step.title} ${step.step.targetSelector || ""} ${(step.step.labels || []).join(" ")} ${(step.step.highlightSelectors || []).join(" ")}`;
  return `${identity} ${step.step.sectionTitle} ${step.pageTitle || ""} ${step.step.figureCaption || ""} ${step.step.instruction || ""} ${step.step.calloutNote || ""}`;
}

function isLiveButton(step: ExecutedStep): boolean {
  if (isArrivalElementor(step.step)) return true;
  const h = `${step.step.title} ${(step.step.labels || []).join(" ")} ${step.step.targetSelector || ""}`;
  return /wp-admin-bar-elementor|elementor_edit|edit with elementor.*(action shortcut|link)|live public website.*elementor.*shortcut/i.test(h);
}

function isPagesRow(step: ExecutedStep): boolean {
  if (isEntryMethodB(step.step)) return true;
  return /all pages|pages directory/i.test(step.step.title) && /edit\.php\?post_type=page/.test(step.step.urlPath);
}

export const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: "welcome",
    sectionTitle: "1. Welcome, Purpose & The 'DO NOT TOUCH' Red List Matrix",
    tocLine: `- [1. Welcome, Purpose & The "DO NOT TOUCH" Red List Matrix](#1-welcome)`,
    fixedStepsCount: 1,
    buildSteps: (_ctx, startIndex) => ({ steps: [], nextIndex: startIndex }),
    takes: [],
    render: (ctx) =>
      renderWelcomeSection({
        domain: ctx.domain,
        businessType: ctx.businessType,
        exampleFileStem: ctx.exampleFileStem,
      }),
  },
  {
    id: "control-room",
    sectionTitle: "2. System Access & WordPress Control Room",
    tocLine: `- [2. System Access & WordPress Control Room](#2-access)`,
    buildSteps: (ctx, startIndex) => section2.buildSteps(ctx, startIndex),
    takes: [
      { key: "login", slot: "login", match: (s) => /login|wp-login/i.test(fullHaystack(s)) },
      { key: "dashboard", slot: "dashboard", match: (s) => section2.ownsPlanStep(s.step) },
    ],
    render: (ctx, taken) =>
      renderControlRoomSection({
        cleanUrl: ctx.cleanUrl,
        stepLogin: taken.login[0],
        stepDashboard: taken.dashboard[0],
        renderScreenshot: ctx.renderScreenshot,
      }),
  },
  {
    id: "entry",
    sectionTitle: "3. Elementor Entry Methods",
    tocLine: [
      `- [3.1 Entry Method A: From the Live Website](#3-elementor-entry)`,
      `- [3.2 Live Edit Button](#3-live-button)`,
      `- [3.3 Entry Method B: From WordPress Backend](#3-entry-method-b)`,
    ].join("\n"),
    buildSteps: (ctx, startIndex) => section3.buildSteps(ctx, startIndex),
    takes: [
      { key: "frontend", slot: "entry-method-a", match: (s) => isEntryMethodA(s.step) },
      { key: "live", slot: "live-button", match: isLiveButton },
      { key: "backend", slot: "entry-method-b", match: isPagesRow },
    ],
    render: (ctx, taken, find) => {
      let md = renderEntryMethodA({
        domain: ctx.domain,
        stepEntryMethodA: taken.frontend[0],
        renderScreenshot: ctx.renderScreenshot,
        missingNote: ctx.missingNote,
      });
      const found =
        find((s) => isArrivalElementor(s.step)) || taken.live[0];
      md += renderArrivalElementor({
        stepArrivalElementor: found,
        renderScreenshot: ctx.renderScreenshot,
        missingNote: ctx.missingNote,
      });
      md += renderEntryMethodB({
        stepEntryMethodB: taken.backend[0],
        renderScreenshot: ctx.renderScreenshot,
        missingNote: ctx.missingNote,
      });
      return md;
    },
  },
  {
    id: "editor",
    sectionTitle: "4. Elementor Editor Overview",
    tocLine: `- [4. Elementor Editor Overview](#4-elementor-editor-overview)`,
    buildSteps: (_ctx, startIndex) => buildEl1Steps(startIndex),
    takes: [{ key: "steps", slot: "el1", match: (s) => isEl1Step(s.step), many: true }],
    render: (ctx, taken) =>
      renderEditorOverview({
        domain: ctx.domain,
        steps: taken.steps,
        renderScreenshot: ctx.renderScreenshot,
        missingNote: ctx.missingNote,
      }),
  },
  {
    id: "panel",
    sectionTitle: "5. Widget Panel (Left Sidebar)",
    tocLine: `- [5. Widget Panel (Left Sidebar)](#5-widget-panel-left-sidebar)`,
    buildSteps: (_ctx, startIndex) => buildEl10Steps(startIndex),
    planFilter: (steps) => steps.filter((st) => st.id === "el10-search" || st.id === "el10-grid"),
    takes: [{ key: "steps", slot: "el10", match: (s) => isEl10Step(s.step), many: true }],
    render: (ctx, taken) =>
      renderWidgetsPanel({
        domain: ctx.domain,
        steps: taken.steps,
        renderScreenshot: ctx.renderScreenshot,
        missingNote: ctx.missingNote,
      }),
  },
  {
    id: "navigator",
    sectionTitle: "6. Navigator Panel",
    tocLine: `- [6. Navigator Panel](#6-navigator-panel)`,
    buildSteps: (_ctx, startIndex) => buildEl2Steps(startIndex),
    takes: [{ key: "steps", slot: "el2", match: (s) => isEl2Step(s.step), many: true }],
    render: (ctx, taken) =>
      renderNavigatorSection({
        domain: ctx.domain,
        steps: taken.steps,
        renderScreenshot: ctx.renderScreenshot,
        missingNote: ctx.missingNote,
      }),
  },
  {
    id: "responsive",
    sectionTitle: "7. Responsive Mode Switcher",
    tocLine: `- [7. Responsive Mode Switcher](#7-responsive-mode-switcher)`,
    buildSteps: (_ctx, startIndex) => buildEl11Steps(startIndex),
    takes: [{ key: "steps", slot: "el11", match: (s) => isEl11Step(s.step), many: true }],
    render: (ctx, taken) =>
      renderResponsiveSwitcher({
        domain: ctx.domain,
        steps: taken.steps,
        renderScreenshot: ctx.renderScreenshot,
        missingNote: ctx.missingNote,
      }),
  },
];

/** Plan steps for the combined guide, in reading order, renumbered. */
export function planGuideSteps(
  ctx: SiteDiscoveryContext,
  pointAtEditor: (steps: PlanStep[]) => void,
): PlanStep[] {
  let idx = 1;
  const steps: PlanStep[] = [];
  for (const entry of GUIDE_SECTIONS) {
    const built = entry.buildSteps(ctx, idx);
    let part = built.steps;
    if (entry.planFilter) part = entry.planFilter(part);
    pointAtEditor(part);
    for (const st of part) {
      st.stepNumber = idx;
      st.figureCaption = st.figureCaption.replace(/^Figure\s+\d+/, `Figure ${idx}`);
      idx++;
      steps.push(st);
    }
  }
  return steps;
}

function describeStep(step: ExecutedStep): string {
  return `${step.step.id} (${step.step.sectionTitle} #${step.step.stepNumber} ${step.step.title})`;
}

/**
 * Claim figure steps for every guide entry in order. Returns taken steps
 * per entry/key plus a claiming finder for render-time fallbacks.
 */
export function claimGuideSteps(guideSteps: ExecutedStep[]): {
  taken: Record<string, Record<string, ExecutedStep[]>>;
  find: (match: (step: ExecutedStep) => boolean) => ExecutedStep | undefined;
} {
  const assigned = new Set<string>();
  const find = (match: (step: ExecutedStep) => boolean): ExecutedStep | undefined => {
    const hit = guideSteps.find((s) => !assigned.has(s.step.id) && match(s));
    if (hit) assigned.add(hit.step.id);
    return hit;
  };
  const taken: Record<string, Record<string, ExecutedStep[]>> = {};
  for (const entry of GUIDE_SECTIONS) {
    taken[entry.id] = {};
    for (const take of entry.takes) {
      if (take.many) {
        const hits = guideSteps.filter((s) => {
          if (assigned.has(s.step.id)) return false;
          if (!take.match(s)) return false;
          assigned.add(s.step.id);
          return true;
        });
        if (hits.length === 0) {
          process.stdout.write(`[synthesis] section slot "${take.slot}" empty: no matching executed step\n`);
        } else {
          hits.forEach((s) => process.stdout.write(`[synthesis] section slot "${take.slot}" took ${describeStep(s)}\n`));
        }
        taken[entry.id][take.key] = hits;
      } else {
        const hit = guideSteps.find((s) => !assigned.has(s.step.id) && take.match(s));
        if (hit) {
          assigned.add(hit.step.id);
          process.stdout.write(`[synthesis] section slot "${take.slot}" took ${describeStep(hit)}\n`);
          taken[entry.id][take.key] = [hit];
        } else {
          process.stdout.write(`[synthesis] section slot "${take.slot}" empty: no matching executed step\n`);
          taken[entry.id][take.key] = [];
        }
      }
    }
  }
  return { taken, find };
}
