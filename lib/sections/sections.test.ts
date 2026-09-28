import { describe, it, expect } from "vitest";
import { dashboardSection, buildDashboardStep } from "./dashboard";
import {
  frontendEntrySection,
  frontendEntryMatchers,
  findSectionExecuted,
} from "./frontend-entry";
import { SECTION_REGISTRY, sectionIdForPlanStep } from "./registry";
import { guidebookSectionScope, generateDeterministicPlan } from "../ai/planner";
import { synthesizeGuidebook } from "../ai/synthesizer";
import type { PlanStep } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";

function planStep(overrides: Partial<PlanStep>): PlanStep {
  return {
    id: "x",
    stepNumber: 1,
    sectionTitle: "Test",
    title: "Test",
    instruction: "Test",
    urlPath: "index.php",
    action: "navigate",
    highlightSelectors: [],
    figureCaption: "Fig",
    ...overrides,
  };
}

function executed(step: PlanStep): ExecutedStep {
  return { step, success: true, screenshotUrl: "https://img/1.png" };
}

describe("section registry", () => {
  it("dashboard owns only the dashboard identity, never posts/pages steps", () => {
    expect(dashboardSection.ownsPlanStep(buildDashboardStep(11))).toBe(true);
    // A Posts step that merely mentions the dashboard in its instruction
    expect(
      dashboardSection.ownsPlanStep(
        planStep({
          title: "News Articles & Posts Management",
          urlPath: "edit.php",
          instruction: "Open the dashboard sidebar and click Add New Post",
          labels: ["Add New Post"],
        }),
      ),
    ).toBe(false);
    // Visit-site shares index.php but belongs to frontend-entry
    expect(
      dashboardSection.ownsPlanStep(
        planStep({
          title: "WordPress Admin Bar — Site Name & Visit Site Shortcut",
          urlPath: "index.php",
          targetSelector: "#wp-admin-bar-site-name",
          labels: ["Site Name", "Visit Site Shortcut"],
        }),
      ),
    ).toBe(false);
  });

  it("frontend-entry matchers stay disjoint", () => {
    const visit = planStep({
      title: "WordPress Admin Bar — Site Name & Visit Site Shortcut",
      urlPath: "index.php",
      action: "hover",
      targetSelector: "#wp-admin-bar-site-name",
      labels: ["Site Name", "Visit Site Shortcut"],
      highlightSelectors: ["#wp-admin-bar-site-name", "#wp-admin-bar-view-site"],
    });
    const arrival = planStep({
      title: "Live Public Website Homepage Arrival",
      urlPath: "https://site.test",
      action: "navigate",
      labels: ["Top Admin Toolbar", "Homepage Headline"],
    });
    expect(frontendEntryMatchers.isVisitSite(visit)).toBe(true);
    expect(frontendEntryMatchers.isArrival(visit)).toBe(false);
    expect(frontendEntryMatchers.isArrival(arrival)).toBe(true);
    expect(frontendEntryMatchers.isVisitSite(arrival)).toBe(false);
    expect(dashboardSection.ownsPlanStep(visit)).toBe(false);
    expect(dashboardSection.ownsPlanStep(arrival)).toBe(false);
  });

  it("findSectionExecuted skips used ids and never returns a foreign step", () => {
    const dash = executed(buildDashboardStep(11));
    const posts = executed(
      planStep({ id: "p", title: "News Articles & Posts Management", urlPath: "edit.php", labels: ["Add New Post"] }),
    );
    const steps = [posts, dash];
    expect(findSectionExecuted(steps, new Set(), (s) => dashboardSection.ownsPlanStep(s))?.step.id).toBe(
      "section-dashboard-overview",
    );
    expect(
      findSectionExecuted(steps, new Set(["section-dashboard-overview"]), (s) => dashboardSection.ownsPlanStep(s)),
    ).toBeUndefined();
  });

  it("registry resolves section ids for checkpoints", () => {
    expect(sectionIdForPlanStep(buildDashboardStep(1))).toBe("dashboard");
    expect(
      SECTION_REGISTRY.map((m) => m.id).sort(),
    ).toEqual(["dashboard", "frontend-entry"]);
    expect(frontendEntrySection.buildSteps({ siteUrl: "https://s", adminUrl: "https://s/wp-admin/", adminMenus: [], detectedComponents: ["elementor"], postTypes: [] }, 1).steps).toHaveLength(3);
  });

  it("welcome scope emits an empty capture plan and a Section-1-only guidebook", async () => {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    process.env.GUIDEBOOK_SECTION_SCOPE = "welcome";
    try {
      expect(guidebookSectionScope()).toBe("welcome");
      const ctx = {
        siteUrl: "https://scope.test",
        adminUrl: "https://scope.test/wp-admin/",
        adminMenus: [],
        detectedComponents: [],
        postTypes: [],
      };
      const plan = generateDeterministicPlan("test", ctx);
      expect(plan.sections).toEqual([]);
      const book = await synthesizeGuidebook(plan, [], ctx);
      expect(book.markdown).toContain("DO NOT TOUCH");
      expect(book.markdown).toContain("8 Golden Rules");
      expect(book.markdown).not.toContain("Understanding the WordPress Control Room Layout");
      expect(book.markdown).not.toContain("## 2. System Access");
      expect(book.markdown).not.toContain("## 3. Elementor");
      expect(book.sections).toHaveLength(1);
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
    }
  });
});
