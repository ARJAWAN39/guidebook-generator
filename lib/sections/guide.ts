import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";
import { section1 } from "./section-1";
import { section2 } from "./section-2";
import { section3 } from "./section-3-entry";
import { el1Section } from "./section-3-elementor-1";
import { el10Section } from "./section-3-elementor-10";
import { el2Section } from "./section-3-elementor-2";
import { el3Section } from "./section-3-elementor-3";
import { el4Section } from "./section-3-elementor-4";
import { el11Section } from "./section-3-elementor-11";

/**
 * Single source of truth for the guide: to show a section file, list its
 * module here — plan steps, figure takes, render, and TOC follow it. Every
 * section-specific matcher, fallback, and filter lives in its own file
 * (see SectionModule guide fields); this file only runs the engine.
 */
export const GUIDE_SECTIONS: SectionModule[] = [
  section1,
  el4Section,
];

export type { GuideTakeSpec, GuideRenderContext, GuideScreenshotRenderer } from "./types";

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
    for (const take of entry.takes ?? []) {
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
