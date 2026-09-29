import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";
import { publicSiteOrigin } from "./types";

export const VISIT_SITE_TITLE = "WordPress Admin Bar — Site Name & Visit Site Shortcut";
export const ARRIVAL_TITLE = "Live Public Website Homepage Arrival";
export const TOPBAR_ELEMENTOR_TITLE = "Live Public Website — Edit with Elementor Action Shortcut";

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

function isVisitSite(step: PlanStep): boolean {
  const h = identityHaystack(step);
  if (/elementor|wp-login|login/i.test(h)) return false;
  return /wp-admin-bar-site-name|wp-admin-bar-view-site|visit site|site name.*admin bar|admin bar.*site name/i.test(h);
}

function isArrival(step: PlanStep): boolean {
  const h = identityHaystack(step);
  if (/elementor|wp-login|login|dashboard|upload|edit\.php|post-new|post\.php|nav-menus|entries|seo|cache/i.test(h)) return false;
  return /homepage arrival|live public website homepage|visitor view.*homepage/i.test(h);
}

function isTopBarElementor(step: PlanStep): boolean {
  const h = identityHaystack(step);
  // The section-3 Figure 3.2 button step belongs to section-3, never here.
  if (/edit with elementor button/i.test(h)) return false;
  return /wp-admin-bar-elementor|elementor_edit|top admin bar.*elementor|elementor.*top admin bar|live public website.*elementor|edit with elementor action shortcut|edit with elementor link|frontend.*elementor|elementor.*frontend/i.test(h);
}

export function buildVisitSiteStep(stepIndex: number, sectionTitle: string): PlanStep {
  return {
    id: "section-frontend-visit-site",
    stepNumber: stepIndex,
    sectionTitle,
    title: VISIT_SITE_TITLE,
    instruction:
      "In the WordPress admin dashboard, hover over your website's name [Site Name] in the top black admin toolbar and click [Visit Site Shortcut] to switch directly to the live public website.",
    urlPath: "index.php",
    action: "hover",
    targetSelector: "#wp-admin-bar-site-name",
    highlightSelectors: ["#wp-admin-bar-site-name", "#wp-admin-bar-view-site"],
    labels: ["Site Name", "Visit Site Shortcut"],
    figureCaption: `Figure ${stepIndex} — WordPress Admin Bar — Site Name & Visit Site Shortcut`,
    calloutNote: "Hover over the site title in the top admin bar to open the quick shortcut to your live public website.",
  };
}

export function buildArrivalStep(stepIndex: number, sectionTitle: string, siteUrl: string): PlanStep {
  return {
    id: "section-frontend-arrival",
    stepNumber: stepIndex,
    sectionTitle,
    title: ARRIVAL_TITLE,
    instruction:
      "After clicking Visit Site, review the live public homepage [Homepage Headline] exactly as visitors see it, with the black admin toolbar [Top Admin Toolbar] across the top while logged in.",
    urlPath: publicSiteOrigin(siteUrl),
    action: "navigate",
    highlightSelectors: ["#wpadminbar", "main h1"],
    labels: ["Top Admin Toolbar", "Homepage Headline"],
    figureCaption: `Figure ${stepIndex} — Live Public Website Homepage Arrival`,
    calloutNote: "This is the visitor view of your homepage; the admin bar proves you are logged in and can jump into editing.",
  };
}

export function buildTopBarElementorStep(stepIndex: number, sectionTitle: string, siteUrl: string): PlanStep {
  return {
    id: "section-frontend-topbar-elementor",
    stepNumber: stepIndex,
    sectionTitle,
    title: TOPBAR_ELEMENTOR_TITLE,
    instruction:
      "While viewing any page on your live public website, click the Edit with Elementor link [Edit with Elementor] in the top black toolbar to directly enter the visual builder.",
    urlPath: publicSiteOrigin(siteUrl),
    action: "hover",
    targetSelector: "[id^=\"wp-admin-bar-elementor_edit\"]",
    highlightSelectors: ["[id^=\"wp-admin-bar-elementor_edit\"]", "#wp-admin-bar-elementor_edit", "#wpadminbar"],
    labels: ["Edit with Elementor", "Header & Footer Shortcuts"],
    figureCaption: `Figure ${stepIndex} — Live Public Website — Edit with Elementor Action Shortcut`,
    calloutNote: "Clicking Edit with Elementor from the live site immediately opens the page in the visual drag-and-drop editor.",
  };
}

export const frontendEntrySection: SectionModule = {
  id: "frontend-entry",
  title: "Live Website Entry",
  buildSteps(ctx: SiteDiscoveryContext, startIndex: number) {
    const compStr = (ctx.detectedComponents || []).join(" ").toLowerCase();
    const menuStr = (ctx.adminMenus || []).map((m) => `${m.title} ${m.url}`).join(" ").toLowerCase();
    const isElementor = compStr.includes("elementor") || menuStr.includes("elementor");
    const sectionTitle = isElementor
      ? "3. Elementor Visual Builder"
      : "2. System Access & WordPress Control Room";
    let idx = startIndex;
    const steps = [
      buildVisitSiteStep(idx++, sectionTitle),
      buildArrivalStep(idx++, sectionTitle, ctx.siteUrl),
      buildTopBarElementorStep(idx++, sectionTitle, ctx.siteUrl),
    ];
    return { steps, nextIndex: idx };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isVisitSite(step) || isArrival(step) || isTopBarElementor(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    const owns = (s: ExecutedStep) => isVisitSite(s.step) || isArrival(s.step) || isTopBarElementor(s.step);
    return steps.find((s) => !usedIds.has(s.step.id) && owns(s));
  },
};

export const frontendEntryMatchers = { isVisitSite, isArrival, isTopBarElementor };

export function findSectionExecuted(
  steps: ExecutedStep[],
  usedIds: Set<string>,
  match: (step: PlanStep) => boolean,
): ExecutedStep | undefined {
  return steps.find((s) => !usedIds.has(s.step.id) && match(s.step));
}
