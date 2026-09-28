import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";

export const DASHBOARD_HIGHLIGHT_SELECTORS = ["#adminmenu", "#wpadminbar"];
export const DASHBOARD_LABELS = ["Navigation Sidebar", "Top Admin Toolbar"];

const TITLE_TOKENS =
  /main wordpress dashboard overview|dashboard overview|control room layout|admin dashboard and|wordpress dashboard & navigation/i;
const EXCLUDE_TOKENS =
  /visit site|view site|wp-admin-bar-site-name|elementor|add new|post-new|post\.php|edit\.php|upload|login/i;

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

function isDashboardIdentity(step: PlanStep): boolean {
  const haystack = identityHaystack(step);
  if (EXCLUDE_TOKENS.test(haystack)) return false;
  return TITLE_TOKENS.test(haystack);
}

export function buildDashboardStep(stepIndex: number): PlanStep {
  return {
    id: "section-dashboard-overview",
    stepNumber: stepIndex,
    sectionTitle: "3. WordPress Dashboard & Navigation",
    title: "Main WordPress Dashboard Overview",
    instruction:
      "Use the left navigation sidebar [Navigation Sidebar] to access content sections and the top admin bar [Top Admin Toolbar] for shortcuts and cache controls.",
    urlPath: "index.php",
    action: "navigate",
    highlightSelectors: [...DASHBOARD_HIGHLIGHT_SELECTORS],
    labels: [...DASHBOARD_LABELS],
    figureCaption: `Figure ${stepIndex} — WordPress Admin Dashboard and Left Navigation`,
    calloutNote: "Ignore update badges and promotional notices during routine updates.",
    preferPlanHighlights: true,
  };
}

/**
 * Normalise any dashboard-overview step (whatever the LLM named it) to the
 * curated sidebar + top-bar targets. Skips the Visit-Site and cache hover
 * steps that share index.php but target specific admin-bar menus.
 */
export function pinDashboardHighlights(steps: PlanStep[]): PlanStep[] {
  return steps.map((st) => {
    const text = `${st.title} ${st.sectionTitle}`;
    const isDashboardView =
      st.urlPath === "index.php" &&
      /dashboard/i.test(text) &&
      !/visit site|view site|cache|purge|elementor/i.test(text) &&
      !(st.targetSelector || "").includes("wp-admin-bar-");
    if (!isDashboardView) return st;
    return {
      ...st,
      highlightSelectors: [...DASHBOARD_HIGHLIGHT_SELECTORS],
      labels: [...DASHBOARD_LABELS],
      preferPlanHighlights: true,
    };
  });
}

export const dashboardSection: SectionModule = {
  id: "dashboard",
  title: "WordPress Dashboard & Navigation",
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    return { steps: [buildDashboardStep(startIndex)], nextIndex: startIndex + 1 };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isDashboardIdentity(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isDashboardIdentity(s.step));
  },
};
