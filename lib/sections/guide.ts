import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { GuideSelection } from "../scans/types";
import { elementorTasksExtra, type SectionModule } from "./types";
import { detectCapabilities, type CapabilityId } from "./capabilities";
import { OPTIONAL_GUIDE_SECTIONS } from "./optional";
import { ecommerceSection } from "./optional/ecommerce";
import { formsSection } from "./optional/forms";
import { section1 } from "./section-1";
import { section2 } from "./section-2";
import { section3 } from "./section-3-entry";
import { el1Section } from "./section-3-elementor-1";
import { el10Section } from "./section-3-elementor-10";
import { el2Section } from "./section-3-elementor-2";
import { el11Section } from "./section-3-elementor-11";
import { el3Section } from "./section-3-elementor-3";
import { el4Section } from "./section-3-elementor-4";
import { el5Section } from "./section-3-elementor-5";
import { el6Section } from "./section-3-elementor-6";
import { el7Section } from "./section-3-elementor-7";
import { el8Section } from "./section-3-elementor-8";
import { el9Section } from "./section-3-elementor-9";
import { blogSection } from "./section-4-blog";
import { mediaSection } from "./section-5-media";
import { clientMenusSection, menusSection } from "./section-6-menus";
import { usersSection } from "./section-7-users";
import { settingsSection } from "./section-8-settings";

/**
 * Single source of truth for the guide: one ordered list drives the scan
 * plan (via planGuideSteps), the figure takes + renders (via claimGuideSteps
 * and the per-entry render closures), and the table of contents. Showing a
 * section file = one entry here; nothing else needs to change.
 *
 * Chapter 19 completed the chapter-by-chapter build. Non-test runs now use
 * the full 19-chapter book; tests default to the Media chapter so the
 * per-section regression suites stay isolated. Set GUIDEBOOK_FULL_GUIDE=0
 * (or 1) to force either mode for a local scan.
 */
export const FULL_GUIDE_SECTIONS: SectionModule[] = [
  section1,
  section2,
  section3,
  el1Section,
  el10Section,
  el2Section,
  el11Section,
  el3Section,
  el4Section,
  el5Section,
  el6Section,
  el7Section,
  el8Section,
  el9Section,
  blogSection,
  mediaSection,
  menusSection,
  usersSection,
  settingsSection,
];

const TEST_GUIDE_SECTIONS: SectionModule[] = [mediaSection];

/**
 * Full-book mode is the production default. Vitest runs with NODE_ENV=test
 * and therefore keeps the isolated Media chapter unless a test opts in.
 */
export function fullGuideEnabled(): boolean {
  if (process.env.GUIDEBOOK_FULL_GUIDE === "1") return true;
  if (process.env.GUIDEBOOK_FULL_GUIDE === "0") return false;
  return process.env.NODE_ENV !== "test";
}

/**
 * A module is included when the site has the capability it documents.
 * Modules with several capabilities are included when any one matches.
 * The capability list can be supplied (a stored plan carries it) so a
 * regenerated book keeps the same optional chapters as the original scan.
 */
export function moduleEnabled(
  module: SectionModule,
  ctx: SiteDiscoveryContext,
  detected: CapabilityId[] = detectCapabilities(ctx),
): boolean {
  if (module.capability) return detected.includes(module.capability);
  if (module.capabilities && module.capabilities.length > 0) {
    return module.capabilities.some((capability) => detected.includes(capability));
  }
  return true;
}

function chapterSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Optional modules get their chapter number at assembly time. */
function withChapterNumber(module: SectionModule, chapterNumber: number): SectionModule {
  const title = module.chapterTitle ?? module.title;
  return {
    ...module,
    chapterNumber,
    guideTitle: `${chapterNumber}. ${title}`,
    tocLine: `- [${chapterNumber}. ${title}](#${chapterNumber}-${chapterSlug(title)})`,
  };
}

/**
 * The chapters of this guidebook.
 *
 * The core 19 chapters are always there. Optional chapters follow, and only
 * the ones whose plugin the site actually has are included: a site without
 * a shop never gets a catalogue chapter, and a site without a backup plugin
 * never gets one either. Absent tools are omitted, not shown as gaps.
 */
/**
 * Client-safe essentials for Business / Informative sites (~10–15 pages).
 * Excludes Settings (Writing/Reading/Permalinks), Users, Manage Locations,
 * and advanced Elementor internals that clients should not touch.
 */
export const ESSENTIAL_GUIDE_SECTIONS: SectionModule[] = [
  section1,
  section2,
  section3,
  el3Section,
  el4Section,
  el5Section,
  el8Section,
  mediaSection,
];

function selectProfileSections(
  selection: GuideSelection,
  ctx?: SiteDiscoveryContext,
  capabilities?: CapabilityId[],
): SectionModule[] {
  const addons = new Set(selection.addons || []);
  const includeElAdv = addons.has("elementor_advanced");

  const list: SectionModule[] = [section1, section2, section3];
  if (includeElAdv) {
    list.push(el1Section, el10Section, el2Section, el11Section);
  }
  list.push(el3Section, el4Section, el5Section);
  if (includeElAdv) {
    list.push(el6Section, el7Section);
  }
  list.push(el8Section);
  if (includeElAdv) {
    list.push(el9Section);
  }
  if (addons.has("blog")) {
    list.push(blogSection);
  }
  list.push(mediaSection);
  if (addons.has("menus")) {
    list.push(clientMenusSection);
  }
  if (addons.has("users")) {
    list.push(usersSection);
  }
  if (ctx) {
    const detected = capabilities ?? detectCapabilities(ctx);
    if (selection.profile === "ecommerce" && moduleEnabled(ecommerceSection, ctx, detected)) {
      list.push(ecommerceSection);
    }
    if (moduleEnabled(formsSection, ctx, detected)) {
      list.push(formsSection);
    }
  }
  return list.map((module, index) => withChapterNumber(module, index + 1));
}

export function guideSections(
  ctx?: SiteDiscoveryContext,
  capabilities?: CapabilityId[],
  selection?: GuideSelection,
): SectionModule[] {
  if (!fullGuideEnabled()) return TEST_GUIDE_SECTIONS;
  if (!elementorTasksExtra()) {
    throw new Error(
      "Full guide requires ELEMENTOR_TASKS_EXTRA=1 so the Elementor editing chapters (el3–el11) have registered task owners.",
    );
  }
  if (selection && selection.profile !== "full") {
    return selectProfileSections(selection, ctx, capabilities);
  }
  if (!ctx) return FULL_GUIDE_SECTIONS;
  // Production keeps the 11-chapter core scope while Chapters 12–19 & optional plugin chapters
  // are deferred; GUIDEBOOK_ENABLE_OPTIONAL=1 lets capability-gating tests exercise OPTIONAL_GUIDE_SECTIONS.
  if (process.env.GUIDEBOOK_ENABLE_OPTIONAL === "1") {
    const detected = capabilities ?? detectCapabilities(ctx);
    const optional = OPTIONAL_GUIDE_SECTIONS.filter((module) => moduleEnabled(module, ctx, detected));
    return [
      ...FULL_GUIDE_SECTIONS,
      ...optional.map((module, index) => withChapterNumber(module, FULL_GUIDE_SECTIONS.length + index + 1)),
    ];
  }
  return [...FULL_GUIDE_SECTIONS];
}

/** Plan steps for the combined guide, in reading order, renumbered. */
export function planGuideSteps(
  ctx: SiteDiscoveryContext,
  pointAtEditor: (steps: PlanStep[]) => void,
  sections: SectionModule[] = guideSections(ctx),
): PlanStep[] {
  let idx = 1;
  const steps: PlanStep[] = [];
  for (const entry of sections) {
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
export function claimGuideSteps(
  guideSteps: ExecutedStep[],
  sections: SectionModule[] = guideSections(),
): {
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
  for (const entry of sections) {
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
