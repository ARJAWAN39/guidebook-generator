import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";

export const DASHBOARD_SIDEBAR_STEP_ID = "section-dashboard-overview";
export const DASHBOARD_TOOLBAR_STEP_ID = "section-dashboard-toolbar";

const EXCLUDE_TOKENS =
  /visit site|view site|wp-admin-bar-site-name|elementor|add new|post-new|post\.php|edit\.php|upload|login|live public website|homepage arrival|public website/i;

function identityHaystack(step: PlanStep): string {
  return `${step.id} ${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

export function isDashboardSidebarStep(step: PlanStep): boolean {
  if (step.id === DASHBOARD_SIDEBAR_STEP_ID) return true;
  const h = identityHaystack(step);
  if (EXCLUDE_TOKENS.test(h)) return false;
  return /left navigation sidebar|dashboard.*sidebar|sidebar.*dashboard/i.test(h);
}

export function isDashboardToolbarStep(step: PlanStep): boolean {
  if (step.id === DASHBOARD_TOOLBAR_STEP_ID) return true;
  const h = identityHaystack(step);
  if (EXCLUDE_TOKENS.test(h)) return false;
  return /top admin toolbar|dashboard.*toolbar|toolbar.*dashboard/i.test(h);
}

export function isDashboardStep(step: PlanStep): boolean {
  if (isDashboardSidebarStep(step) || isDashboardToolbarStep(step)) return true;
  const h = identityHaystack(step);
  if (EXCLUDE_TOKENS.test(h)) return false;
  return /dashboard overview|control room|wordpress dashboard/i.test(h);
}

/**
 * Normalise a legacy LLM dashboard-overview step to the curated sidebar
 * target. The guide plan itself uses two separate steps (sidebar, toolbar);
 * this compatibility pin keeps AI guesses such as Save Draft out of the
 * single dashboard figure.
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
      highlightSelectors: ["#adminmenu"],
      labels: ["Navigation Sidebar"],
      preferPlanHighlights: true,
    };
  });
}

export function buildDashboardStep(stepIndex: number): PlanStep {
  return {
    id: DASHBOARD_SIDEBAR_STEP_ID,
    stepNumber: stepIndex,
    sectionTitle: "2. WordPress Dashboard & Navigation",
    title: "WordPress Dashboard — Left Navigation Sidebar",
    instruction:
      "Look at the left sidebar [Navigation Sidebar]. Every admin area starts here: Dashboard, Posts, Media, Pages, Appearance, Plugins, Users, Tools, and Settings.",
    urlPath: "index.php",
    action: "navigate",
    targetSelector: "#adminmenu",
    highlightSelectors: ["#adminmenu"],
    labels: ["Navigation Sidebar"],
    figureCaption: `Figure ${stepIndex} — WordPress Dashboard Left Navigation Sidebar`,
    calloutNote:
      "Start every task from this sidebar. Items on the Red List, such as Plugins and Users, are support-only.",
    preferPlanHighlights: true,
  };
}

export function buildDashboardToolbarStep(stepIndex: number): PlanStep {
  return {
    stepNumber: stepIndex,
    id: DASHBOARD_TOOLBAR_STEP_ID,
    sectionTitle: "2. WordPress Dashboard & Navigation",
    title: "WordPress Dashboard — Top Admin Toolbar",
    instruction:
      "Look at the thin bar across the very top [Top Admin Toolbar]. It holds your site name and Visit Site shortcut on the left, and your account and logout menu on the right.",
    urlPath: "index.php",
    action: "navigate",
    targetSelector: "#wpadminbar",
    highlightSelectors: ["#wpadminbar"],
    labels: ["Top Admin Toolbar"],
    figureCaption: `Figure ${stepIndex} — WordPress Dashboard Top Admin Toolbar with Site Name and Visit Site`,
    calloutNote:
      "The top bar is a shortcut strip, not a second menu. Use it to visit the live site or to log out.",
    preferPlanHighlights: true,
  };
}

export interface DashboardRenderArgs {
  stepSidebar?: ExecutedStep;
  stepToolbar?: ExecutedStep;
  usersChapter?: number;
  settingsChapter?: number;
  renderScreenshot: (
    step?: ExecutedStep,
    captionTitle?: string,
    figureLabel?: string,
  ) => string;
  missingNote: string;
}

/** Renders Chapter 2 as two single-target figures plus text-only panels. */
export function renderDashboardSection(args: DashboardRenderArgs): string {
  const { stepSidebar, stepToolbar, usersChapter, settingsChapter, renderScreenshot, missingNote } = args;
  let md = `## 2. WordPress Dashboard & Navigation\n\n`;
  md += `After signing in, WordPress opens the **Dashboard**. It looks busy at first, but you only need two navigation areas for daily work: the left sidebar and the thin top toolbar.\n\n`;

  md += `### 2.1 The Left Navigation Sidebar\n`;
  md += `The column down the left side is the main map of the admin area:\n\n`;
  md += `1. **Dashboard** returns you to this overview screen.\n`;
  md += `2. **Posts** manages dated news articles and announcements.\n`;
  md += `3. **Media** stores images, logos, and PDF brochures.\n`;
  md += `4. **Pages** manages permanent pages such as Home, About, and Contact.\n`;
  if (usersChapter && settingsChapter) {
    md += `5. **Appearance** and **Plugins** are support-only. **Users** and **Settings** are covered in Chapters ${usersChapter} and ${settingsChapter}: you may add Editors, Authors, Contributors, or Subscribers, update your own profile, and review site settings. Administrator changes, account deletion, site addresses, permalinks, membership, and policy publication need Shinjiru's approval.\n\n`;
  } else {
    md += `5. **Appearance** and **Plugins** are support-only. **Users** and **Settings** control site-wide behavior: you may update your own profile and review general details, while Administrator changes, account deletion, site addresses, permalinks, membership, and policy publication need Shinjiru's approval.\n\n`;
  }
  md +=
    renderScreenshot(
      stepSidebar,
      "WordPress Dashboard Left Navigation Sidebar",
      "2.1",
    ) || missingNote;

  md += `### 2.2 The Top Admin Toolbar\n`;
  md += `The thin bar across the very top follows you around the admin area:\n\n`;
  md += `1. On the left, the site name opens a shortcut menu. Choose **Visit Site** to view the public website while still logged in.\n`;
  md += `2. On the right, your account name opens the logout menu. Always log out on a shared computer.\n`;
  md += `3. If your site shows a cache purge button in this bar, use it after publishing. If there is no such button, ask Shinjiru Support to clear the cache.\n\n`;
  md +=
    renderScreenshot(
      stepToolbar,
      "WordPress Dashboard Top Admin Toolbar with Site Name and Visit Site",
      "2.2",
    ) || missingNote;

  md += `### 2.3 The Dashboard Panels\n`;
  md += `The middle of the screen contains dashboard panels chosen for this site. Common examples include **At a Glance**, **Quick Draft**, and **Site Health Status**:\n\n`;
  md += `- **At a Glance** shows how many pages and posts the site has.\n`;
  md += `- **Quick Draft** lets you jot down a draft idea, but it is not your main publishing workflow.\n`;
  md += `- **Site Health Status** warns about technical issues. Report anything marked critical to Shinjiru Support instead of fixing it yourself.\n\n`;
  md += `You now know the two navigation areas. The next chapter shows how to find pages and open them for editing.\n\n`;
  return md;
}

export const section2: SectionModule = {
  id: "section-2",
  title: "WordPress Dashboard & Navigation",
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const sidebar = buildDashboardStep(startIndex);
    const toolbar = buildDashboardToolbarStep(startIndex + 1);
    return { steps: [sidebar, toolbar], nextIndex: startIndex + 2 };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isDashboardStep(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isDashboardStep(s.step));
  },
  guideTitle: "2. WordPress Dashboard & Navigation",
  tocLine: `- [2. WordPress Dashboard & Navigation](#2-wordpress-dashboard--navigation)`,
  takes: [
    {
      key: "sidebar",
      slot: "dashboard-sidebar",
      match: (s) => isDashboardSidebarStep(s.step),
    },
    {
      key: "toolbar",
      slot: "dashboard-toolbar",
      match: (s) => isDashboardToolbarStep(s.step),
    },
  ],
  renderGuide: (_ctx, taken) =>
    renderDashboardSection({
      stepSidebar: taken.sidebar?.[0],
      stepToolbar: taken.toolbar?.[0],
      usersChapter: _ctx.chapterByKey?.users,
      settingsChapter: _ctx.chapterByKey?.settings,
      renderScreenshot: _ctx.renderScreenshot,
      missingNote: _ctx.missingNote,
    }),
};
