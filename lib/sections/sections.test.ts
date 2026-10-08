import { describe, it, expect, vi } from "vitest";
import type { Page } from "playwright";
import { readFileSync } from "node:fs";
import { section2, buildDashboardStep } from "./section-2";
import { prepareEl2Step, restoreEl2Step } from "./section-3-elementor-2";
import { restoreEl10Step } from "./section-3-elementor-10";
import {
  frontendEntrySection,
  frontendEntryMatchers,
  findSectionExecuted,
} from "./frontend-entry";
import { SECTION_REGISTRY, sectionIdForPlanStep } from "./registry";
import { publicSiteOrigin } from "./types";
import { guidebookSectionScope, generateDeterministicPlan, type PlanStep } from "../ai/planner";
import { synthesizeGuidebook } from "../ai/synthesizer";
import { dedupeExecutedSteps } from "../ai/system-understanding";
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
    expect(section2.ownsPlanStep(buildDashboardStep(11))).toBe(true);
    // A Posts step that merely mentions the dashboard in its instruction
    expect(
      section2.ownsPlanStep(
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
      section2.ownsPlanStep(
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
    expect(section2.ownsPlanStep(visit)).toBe(false);
    expect(section2.ownsPlanStep(arrival)).toBe(false);
  });

  it("findSectionExecuted skips used ids and never returns a foreign step", () => {
    const dash = executed(buildDashboardStep(11));
    const posts = executed(
      planStep({ id: "p", title: "News Articles & Posts Management", urlPath: "edit.php", labels: ["Add New Post"] }),
    );
    const steps = [posts, dash];
    expect(findSectionExecuted(steps, new Set(), (s) => section2.ownsPlanStep(s))?.step.id).toBe(
      "section-dashboard-overview",
    );
    expect(
      findSectionExecuted(steps, new Set(["section-dashboard-overview"]), (s) => section2.ownsPlanStep(s)),
    ).toBeUndefined();
  });

  it("registry resolves section ids for checkpoints", () => {
    expect(sectionIdForPlanStep(buildDashboardStep(1))).toBe("section-2");
    expect(
      SECTION_REGISTRY.map((m) => m.id).sort(),
    ).toEqual(["frontend-entry", "section-2", "section-3", "section-3-elementor-1", "section-3-elementor-2"]);
    expect(frontendEntrySection.buildSteps({ siteUrl: "https://s", adminUrl: "https://s/wp-admin/", adminMenus: [], detectedComponents: ["elementor"], postTypes: [] }, 1).steps).toHaveLength(3);
  });

  it("welcome scope emits an empty capture plan; guide still renders all 7 sections", async () => {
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
      expect(book.markdown).toContain("## 7. Responsive Mode Switcher");
      expect(book.markdown).toContain("Screenshot missing");
      expect(book.markdown).not.toContain("![Figure");
      expect(book.sections).toHaveLength(7);
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
    }
  });

  it("section2 scope plans login+dashboard only; guide renders all 7 sections", async () => {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    process.env.GUIDEBOOK_SECTION_SCOPE = "section2";
    try {
      const ctx = {
        siteUrl: "https://scope2.test",
        adminUrl: "https://scope2.test/wp-admin/",
        adminMenus: [],
        detectedComponents: ["elementor"],
        postTypes: [],
      };
      const plan = generateDeterministicPlan("test", ctx);
      const titles = plan.sections.flatMap((s) => s.steps).map((s) => s.title);
      expect(titles).toEqual(["WordPress Admin Login Portal", "Main WordPress Dashboard Overview"]);
      const book = await synthesizeGuidebook(plan, [], ctx);
      expect(book.markdown).toContain("## 2. System Access & WordPress Control Room");
      expect(book.markdown).toContain("## 7. Responsive Mode Switcher");
      expect(book.markdown).toContain("Screenshot missing");
      expect(book.sections).toHaveLength(7);
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
    }
  });

  it("section3 scope renders entry plus editor figures in the combined guide", async () => {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    process.env.GUIDEBOOK_SECTION_SCOPE = "section3";
    try {
      const ctx = {
        siteUrl: "https://scope3.test",
        adminUrl: "https://scope3.test/wp-admin/",
        adminMenus: [],
        detectedComponents: ["elementor"],
        postTypes: [],
      };
      const plan = generateDeterministicPlan("test", ctx);
      const titles = plan.sections.flatMap((s) => s.steps).map((s) => s.title);
      expect(titles.slice(0, 5)).toEqual([
        "WordPress Admin Login Portal",
        "Main WordPress Dashboard Overview",
        "WordPress Admin Bar — Site Name & Visit Site Shortcut",
        "Live Public Website — Edit with Elementor Button",
        "All Pages — Edit with Elementor Row Shortcut",
      ]);
      const book = await synthesizeGuidebook(plan, [], ctx);
      expect(book.markdown).toContain("## 7. Responsive Mode Switcher");
      expect(book.markdown).toContain("Screenshot missing");
      expect(book.markdown).not.toContain("![Figure");
      expect(book.sections).toHaveLength(7);
      // Public steps navigate to the homepage origin, never /wp-admin.
      const arrival = plan.sections.flatMap((s) => s.steps).find((s) => s.id === "section-arrival-elementor");
      expect(arrival?.urlPath).toBe("https://scope3.test");
      expect(publicSiteOrigin("https://x.test/wp-admin")).toBe("https://x.test");
      // With evidence, figures use section labels 3.1 / 3.2 / 3.3.
      const withEvidence = plan.sections.flatMap((s) => s.steps).map((st, i) => ({
        step: st,
        success: true,
        screenshotUrl: `https://img/${i}.png`,
        pageTitle: st.title,
        currentUrl: st.urlPath,
        evidence: { buttons: ["B"], headings: ["H"], tableRows: [] as string[], tabs: [] as string[] },
      }));
      const book2 = await synthesizeGuidebook(plan, withEvidence, ctx);
      expect(book2.markdown).toContain("## 7. Responsive Mode Switcher");
      expect(book2.markdown).toContain("Figure 1 —");
      expect(book2.markdown).toContain("Figure 3.1 —");
      expect(book2.markdown).toContain("Figure 4.1 —");
      // No el10/el2/el11 steps in a section3 plan: those slots show missing notes.
      expect(book2.markdown).toContain("Screenshot missing");
      expect(book2.markdown).not.toContain("Figure 5.1 —");
      expect(book2.markdown).not.toContain("Figure 6.1 —");
      expect(book2.markdown).not.toContain("Figure 7.1 —");
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
    }
  });

  it("guide scope plans all 15 module steps and renders the combined guide", async () => {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    process.env.GUIDEBOOK_SECTION_SCOPE = "guide";
    try {
      expect(guidebookSectionScope()).toBe("guide");
      const ctx = {
        siteUrl: "https://guide.test/wp-admin",
        adminUrl: "https://guide.test/wp-admin/",
        adminMenus: [],
        detectedComponents: ["elementor"],
        postTypes: [],
      };
      const plan = generateDeterministicPlan("test", ctx);
      const steps = plan.sections.flatMap((s) => s.steps);
      expect(steps).toHaveLength(15);
      expect(steps.map((s) => s.id)).toEqual([
        "section-login-portal",
        "section-dashboard-overview",
        "section-frontend-visit-site",
        "section-arrival-elementor",
        "section-entry-method-b",
        "el1-add",
        "el1-preview",
        "el1-canvas",
        "el10-search",
        "el10-grid",
        "el2-open-structure",
        "el2-expand-container",
        "el2-select-widget",
        "el2-close-structure",
        "el11-devices",
      ]);
      const withEvidence = steps.map((st, i) => ({
        step: st,
        success: true,
        screenshotUrl: `https://img/${i}.png`,
        pageTitle: st.title,
        currentUrl: st.urlPath,
        evidence: { buttons: ["B"], headings: ["H"], tableRows: [] as string[], tabs: [] as string[] },
      }));
      const book = await synthesizeGuidebook(plan, withEvidence, ctx);
      expect(book.markdown).toContain("DO NOT TOUCH");
      expect(book.markdown).toContain("Figure 1 —");
      expect(book.markdown).toContain("Figure 2 —");
      expect(book.markdown).toContain("Figure 3.1 —");
      expect(book.markdown).toContain("Figure 3.2 —");
      expect(book.markdown).toContain("Figure 3.3 —");
      expect(book.markdown).toContain("Figure 4.1 —");
      expect(book.markdown).toContain("Figure 4.3 —");
      expect(book.markdown).toContain("Figure 5.1 —");
      expect(book.markdown).toContain("Figure 5.2 —");
      expect(book.markdown).toContain("Figure 6.1 —");
      expect(book.markdown).toContain("Figure 6.4 —");
      expect(book.markdown).toContain("Figure 7.1 —");
      expect(book.markdown).not.toContain("Screenshot missing");
      expect(book.markdown).not.toContain("## Appendix");
      expect(book.sections).toHaveLength(7);
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
    }
  });

  it("dedupe keeps visit-site and dashboard as separate workflows", () => {
    const base = {
      success: true,
      screenshotUrl: "https://img/1.png",
      pageTitle: "Dashboard ‹ Test — WordPress",
      currentUrl: "https://test/wp-admin/index.php",
      evidence: { buttons: [], headings: [], tableRows: [], tabs: [] },
    };
    const dashboard = {
      ...base,
      step: {
        id: "d", stepNumber: 2, sectionTitle: "t", title: "Main WordPress Dashboard Overview",
        instruction: "x", urlPath: "index.php", action: "navigate" as const,
        highlightSelectors: [], figureCaption: "f",
      },
    };
    const visitSite = {
      ...base,
      step: {
        id: "v", stepNumber: 1, sectionTitle: "t",
        title: "WordPress Admin Bar — Site Name & Visit Site Shortcut",
        instruction: "x", urlPath: "index.php", action: "hover" as const,
        targetSelector: "#wp-admin-bar-site-name",
        highlightSelectors: ["#wp-admin-bar-site-name"], figureCaption: "f",
      },
    };
    const { steps, duplicateGroups } = dedupeExecutedSteps([dashboard, visitSite]);
    expect(steps.map((s) => s.step.id).sort()).toEqual(["d", "v"]);
    expect(duplicateGroups).toEqual([]);
  });

  it("elementor1 scope renders editor figures inside the combined guide", async () => {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    process.env.GUIDEBOOK_SECTION_SCOPE = "elementor1";
    try {
      expect(guidebookSectionScope()).toBe("elementor1");
      const ctx = {
        siteUrl: "https://scope4.test/wp-admin",
        adminUrl: "https://scope4.test/wp-admin/",
        adminMenus: [],
        detectedComponents: ["elementor"],
        postTypes: [],
      };
      const plan = generateDeterministicPlan("test", ctx);
      const steps = plan.sections.flatMap((s) => s.steps);
      expect(steps).toHaveLength(3);
      expect(steps.map((s) => s.id)).toEqual(["el1-add", "el1-preview", "el1-canvas"]);
      expect(steps[0].title).toBe("Top Bar — Add Element");
      const book = await synthesizeGuidebook(plan, [], ctx);
      // Combined guide: el1 slots miss without evidence, rest miss too.
      expect(book.markdown).toContain("## 4. Elementor Editor Overview");
      expect(book.markdown).toContain("## 7. Responsive Mode Switcher");
      expect(book.markdown).toContain("Screenshot missing");
      expect(book.markdown).not.toContain("![Figure");
      expect(book.sections).toHaveLength(7);
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
    }
  });

  it("elementor-tasks scope renders navigator figures inside the combined guide", async () => {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    process.env.GUIDEBOOK_SECTION_SCOPE = "elementor-tasks";
    try {
      expect(guidebookSectionScope()).toBe("elementor-tasks");
      const ctx = {
        siteUrl: "https://scope10.test/wp-admin",
        adminUrl: "https://scope10.test/wp-admin/",
        adminMenus: [],
        detectedComponents: ["elementor"],
        postTypes: [],
      };
      const plan = generateDeterministicPlan("test", ctx);
      const steps = plan.sections.flatMap((s) => s.steps);
      expect(steps.map((s) => s.id)).toEqual(["el2-open-structure", "el2-expand-container", "el2-select-widget", "el2-close-structure"]);
      const withEvidence = steps.map((st, i) => ({
        step: st,
        success: true,
        screenshotUrl: `https://img/w${i}.png`,
        pageTitle: st.title,
        currentUrl: st.urlPath,
        evidence: { buttons: ["B"], headings: ["H"], tableRows: [] as string[], tabs: [] as string[] },
      }));
      const book = await synthesizeGuidebook(plan, withEvidence, ctx);
      expect(book.markdown).toContain("## 6. Navigator Panel");
      expect(book.markdown).toContain("Figure 6.1 —");
      expect(book.markdown).toContain("Figure 6.4 —");
      // Other sections miss without their evidence.
      expect(book.markdown).toContain("Screenshot missing");
      expect(book.sections).toHaveLength(7);
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
    }
  });

  it("elementor-responsive scope renders the switcher figure", async () => {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    process.env.GUIDEBOOK_SECTION_SCOPE = "elementor-responsive";
    try {
      expect(guidebookSectionScope()).toBe("elementor-responsive");
      const ctx = {
        siteUrl: "https://scope11.test/wp-admin",
        adminUrl: "https://scope11.test/wp-admin/",
        adminMenus: [],
        detectedComponents: ["elementor"],
        postTypes: [],
      };
      const plan = generateDeterministicPlan("test", ctx);
      const steps = plan.sections.flatMap((s) => s.steps);
      expect(steps.map((s) => s.id)).toEqual(["el11-devices"]);
      const withEvidence = steps.map((st, i) => ({
        step: st,
        success: true,
        screenshotUrl: `https://img/r${i}.png`,
        pageTitle: st.title,
        currentUrl: st.urlPath,
        evidence: { buttons: ["B"], headings: ["H"], tableRows: [] as string[], tabs: [] as string[] },
      }));
      const book = await synthesizeGuidebook(plan, withEvidence, ctx);
      expect(book.markdown).toContain("## 7. Responsive Mode Switcher");
      expect(book.markdown).toContain("Figure 7.1 —");
      // Other sections miss without their evidence.
      expect(book.markdown).toContain("Screenshot missing");
      expect(book.sections).toHaveLength(7);
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
    }
  });

  it("excluded steps with reasons survive into the guide as specific notes", async () => {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    process.env.GUIDEBOOK_SECTION_SCOPE = "elementor-responsive";
    try {
      const ctx = {
        siteUrl: "https://scopex.test/wp-admin",
        adminUrl: "https://scopex.test/wp-admin/",
        adminMenus: [],
        detectedComponents: ["elementor"],
        postTypes: [],
      };
      const plan = generateDeterministicPlan("test", ctx);
      const steps = plan.sections.flatMap((s) => s.steps);
      const failed = steps.map((st) => ({
        step: st,
        success: false,
        pageTitle: st.title,
        currentUrl: st.urlPath,
        evidenceQuality: "excluded" as const,
        exclusionReason: "Screenshot timed out due to page rendering delay.",
        evidence: { buttons: ["B"], headings: ["H"], tableRows: [] as string[], tabs: [] as string[] },
      }));
      const book = await synthesizeGuidebook(plan, failed, ctx);
      // Exact timeout reason is shown in simple English, no log jargon.
      expect(book.markdown).toContain("The page took too long to load, so the photo could not be taken.");
      expect(book.markdown).toContain("Screenshot missing");
      expect(book.markdown).not.toContain("screenshot_excluded");
      expect(book.markdown).not.toContain("visual_evidence_rejected");
      expect(book.markdown).not.toContain("scan findings log");
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
    }
  });

  it("entry scope plans 3 entry steps and renders them inside the combined guide", async () => {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    process.env.GUIDEBOOK_SECTION_SCOPE = "entry";
    try {
      expect(guidebookSectionScope()).toBe("entry");
      const ctx = {
        siteUrl: "https://entry.test/wp-admin",
        adminUrl: "https://entry.test/wp-admin/",
        adminMenus: [],
        detectedComponents: ["elementor"],
        postTypes: [],
      };
      const plan = generateDeterministicPlan("test", ctx);
      const steps = plan.sections.flatMap((s) => s.steps);
      expect(steps).toHaveLength(3);
      expect(steps[0].id).toBe("section-frontend-visit-site");
      const withEvidence = steps.map((st, i) => ({
        step: st,
        success: true,
        screenshotUrl: `https://img/${i}.png`,
        pageTitle: st.title,
        currentUrl: st.urlPath,
        evidence: { buttons: ["B"], headings: ["H"], tableRows: [] as string[], tabs: [] as string[] },
      }));
      const book = await synthesizeGuidebook(plan, withEvidence, ctx);
      expect(book.markdown).toContain("## 7. Responsive Mode Switcher");
      expect(book.markdown).toContain("Figure 3.1 —");
      expect(book.markdown).toContain("Figure 3.2 —");
      expect(book.markdown).toContain("Figure 3.3 —");
      expect(book.markdown).toContain("Screenshot missing");
      expect(book.sections).toHaveLength(7);
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
    }
  });

  it("elementor-tasks scope renders the navigator panel", async () => {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    const prevExtra = process.env.ELEMENTOR_TASKS_EXTRA;
    process.env.GUIDEBOOK_SECTION_SCOPE = "elementor-tasks";
    delete process.env.ELEMENTOR_TASKS_EXTRA;
    try {
      const ctx = {
        siteUrl: "https://tasks.test/wp-admin",
        adminUrl: "https://tasks.test/wp-admin/",
        adminMenus: [],
        detectedComponents: ["elementor"],
        postTypes: [],
      };
      const plan = generateDeterministicPlan("test", ctx);
      const steps = plan.sections.flatMap((s) => s.steps);
      expect(steps).toHaveLength(4);
      expect(steps[0].id).toBe("el2-open-structure");
      expect(steps[steps.length - 1].id).toBe("el2-close-structure");
      const book = await synthesizeGuidebook(plan, [], ctx);
      expect(book.markdown).toContain("## 6. Navigator Panel");
      expect(book.markdown).toContain("## 7. Responsive Mode Switcher");
      expect(book.markdown).toContain("Screenshot missing");
      expect(book.sections).toHaveLength(7);
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
      if (prevExtra === undefined) delete process.env.ELEMENTOR_TASKS_EXTRA;
      else process.env.ELEMENTOR_TASKS_EXTRA = prevExtra;
    }
  });

  it("elementor-tasks extra scope renders navigator plus appendix-free guide", async () => {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    const prevExtra = process.env.ELEMENTOR_TASKS_EXTRA;
    process.env.GUIDEBOOK_SECTION_SCOPE = "elementor-tasks";
    process.env.ELEMENTOR_TASKS_EXTRA = "1";
    try {
      const ctx = {
        siteUrl: "https://tasks.test/wp-admin",
        adminUrl: "https://tasks.test/wp-admin/",
        adminMenus: [],
        detectedComponents: ["elementor"],
        postTypes: [],
      };
      const plan = generateDeterministicPlan("test", ctx);
      const steps = plan.sections.flatMap((s) => s.steps);
      expect(steps).toHaveLength(25);
      expect(steps[0].id).toBe("el2-open-structure");
      expect(steps[steps.length - 1].id).toBe("el9-revisions-tab");
      const book = await synthesizeGuidebook(plan, [], ctx);
      expect(book.markdown).toContain("## 6. Navigator Panel");
      expect(book.markdown).toContain("## 7. Responsive Mode Switcher");
      expect(book.markdown).toContain("Screenshot missing");
      expect(book.markdown).not.toContain("## 14. Revision History and Undo");
      expect(book.sections).toHaveLength(7);
      // Registry is load-time gated: fresh modules under EXTRA=1 resolve all.
      vi.resetModules();
      const reloaded = await import("./registry");
      expect(reloaded.SECTION_REGISTRY.map((m) => m.id)).toContain("section-3-elementor-9");
      expect(reloaded.SECTION_REGISTRY.map((m) => m.id)).toContain("section-3-elementor-2");
      expect(reloaded.SECTION_REGISTRY.map((m) => m.id)).toContain("section-3-elementor-10");
      expect(reloaded.SECTION_REGISTRY.map((m) => m.id)).toContain("section-3-elementor-11");
      vi.resetModules();
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
      if (prevExtra === undefined) delete process.env.ELEMENTOR_TASKS_EXTRA;
      else process.env.ELEMENTOR_TASKS_EXTRA = prevExtra;
    }
  });

  it("responsive evidence renders as Figure 7.1", async () => {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    process.env.GUIDEBOOK_SECTION_SCOPE = "elementor-responsive";
    try {
      const ctx = {
        siteUrl: "https://steal.test/wp-admin",
        adminUrl: "https://steal.test/wp-admin/",
        adminMenus: [],
        detectedComponents: ["elementor"],
        postTypes: [],
      };
      const plan = generateDeterministicPlan("test", ctx);
      const withEvidence = plan.sections.flatMap((s) => s.steps).map((st, i) => ({
        step: st,
        success: true,
        screenshotUrl: `https://img/${i}.png`,
        pageTitle: st.title,
        currentUrl: st.urlPath,
        evidence: { buttons: ["B"], headings: ["H"], tableRows: [] as string[], tabs: [] as string[] },
      }));
      const book = await synthesizeGuidebook(plan, withEvidence, ctx);
      // No appendix: the switcher figure renders inline, other slots miss.
      expect(book.markdown).not.toContain("## Appendix");
      expect(book.markdown).toContain("Figure 7.1 —");
      expect(book.markdown).toContain("Screenshot missing");
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
    }
  });

  it("slots claim login, dashboard, and visit steps in the combined guide", async () => {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    delete process.env.GUIDEBOOK_SECTION_SCOPE;
    try {
      const ctx = {
        siteUrl: "https://stable.test/wp-admin",
        adminUrl: "https://stable.test/wp-admin/",
        adminMenus: [],
        detectedComponents: ["elementor"],
        postTypes: [],
      };
      const mk = (step: PlanStep, i: number): ExecutedStep => ({
        step,
        success: true,
        screenshotUrl: `https://img/${i}.png`,
        pageTitle: step.title,
        currentUrl: step.urlPath,
        evidence: { buttons: ["B"], headings: ["H"], tableRows: [] as string[], tabs: [] as string[] },
      });
      const login = {
        id: "login", stepNumber: 1, sectionTitle: "2. System Access", title: "WordPress Admin Login Portal",
        instruction: "Log in.", urlPath: "wp-login.php", action: "navigate" as const,
        highlightSelectors: ["#user_login"], labels: ["Username"], figureCaption: "Figure 1 — Login",
      };
      const dashboard = {
        id: "dash", stepNumber: 2, sectionTitle: "3. WordPress Dashboard", title: "Main WordPress Dashboard Overview",
        instruction: "Use the sidebar [Navigation Sidebar] and top bar [Top Admin Toolbar].",
        urlPath: "index.php", action: "navigate" as const,
        highlightSelectors: ["#adminmenu", "#wpadminbar"], labels: ["Navigation Sidebar", "Top Admin Toolbar"],
        figureCaption: "Figure 2 — Dashboard",
      };
      // Decoy mentions "dashboard" in passing but is a posts step.
      const decoy = {
        id: "decoy", stepNumber: 3, sectionTitle: "8. News", title: "News Articles & Posts Management",
        instruction: "Open the dashboard sidebar and click Add New Post.",
        urlPath: "edit.php", action: "navigate" as const,
        highlightSelectors: ["#the-list"], labels: ["Articles List"],
        figureCaption: "Figure 3 — Posts",
      };
      const visit = {
        id: "visit", stepNumber: 4, sectionTitle: "3. Elementor", title: "WordPress Admin Bar — Site Name & Visit Site Shortcut",
        instruction: "Hover [Site Name], click [Visit Site Shortcut].",
        urlPath: "index.php", action: "hover" as const, targetSelector: "#wp-admin-bar-site-name",
        highlightSelectors: ["#wp-admin-bar-site-name"], labels: ["Site Name", "Visit Site Shortcut"],
        figureCaption: "Figure 4 — Visit Site",
      };
      const plan = generateDeterministicPlan("test", ctx);
      const book = await synthesizeGuidebook(
        plan,
        [login, dashboard, decoy, visit].map((s, i) => mk(s, i)),
        ctx,
      );
      const md = book.markdown;
      expect(md).toContain("Figure 1 — WordPress Administrator Login Gateway");
      expect(md).toContain("Figure 2 — WordPress Admin Dashboard");
      // Visit renders as Figure 3.1 (section-3 explicit label), not "Figure 3 —".
      expect(md).toContain("Figure 3.1 — WordPress Admin Bar");
      // Module sections miss without their evidence.
      expect(md).toContain("Screenshot missing");
      expect(book.sections).toHaveLength(7);
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
    }
  });

  it("el10 search restore verifies the Widgets tab and throws with context", async () => {
    const activeWidgetsPage = {
      click: async () => undefined,
      waitForTimeout: async () => undefined,
      fill: async () => undefined,
      $eval: async () => "",
      evaluate: async () => true,
    } as unknown as Page;
    await expect(restoreEl10Step(activeWidgetsPage, "search")).resolves.toBeUndefined();
    const stuckPage = {
      click: async () => undefined,
      waitForTimeout: async () => undefined,
      fill: async () => undefined,
      $eval: async () => "",
      evaluate: async () => false,
    } as unknown as Page;
    await expect(restoreEl10Step(stuckPage, "search")).rejects.toThrow(
      "section-3-elementor-10:restore:search",
    );
  });

  it("el2 restore deselects our selection and throws with context", async () => {
    let active = true;
    const selectablePage = {
      $: async (sel: unknown) => String(sel).includes("header")
        ? null
        : { boundingBox: async () => ({ width: 200, height: 200 }), isVisible: async () => true },
      click: async () => undefined,
      waitForTimeout: async () => undefined,
      waitForFunction: async () => undefined,
      fill: async () => undefined,
      keyboard: { press: async () => undefined },
      locator: () => ({ first: () => ({ click: async () => undefined }) }),
      evaluate: async (fn: unknown, arg?: unknown) => {
        if (typeof fn !== "function") return null;
        if (arg === undefined) return "widget-abc";
        active = false;
        return active;
      },
    } as unknown as Page;
    await prepareEl2Step(selectablePage, "select-widget");
    await expect(restoreEl2Step(selectablePage, "select-widget")).resolves.toBeUndefined();
    const stuckPage = {
      $: async (sel: unknown) => String(sel).includes("header")
        ? null
        : { boundingBox: async () => ({ width: 200, height: 200 }), isVisible: async () => true },
      click: async () => undefined,
      waitForTimeout: async () => undefined,
      waitForFunction: async () => undefined,
      keyboard: { press: async () => undefined },
      locator: () => ({ first: () => ({ click: async () => undefined }) }),
      evaluate: async (fn: unknown, arg?: unknown) => {
        if (typeof fn !== "function") return null;
        if (arg === undefined) return "widget-stuck";
        return true;
      },
    } as unknown as Page;
    await prepareEl2Step(stuckPage, "select-widget");
    await expect(restoreEl2Step(stuckPage, "select-widget")).rejects.toThrow(
      "section-3-elementor-2:restore:select-widget",
    );
  });

  it("section restores never swallow errors silently", () => {
    for (const file of ["section-3-elementor-10.ts", "section-3-elementor-2.ts"]) {
      const src = readFileSync(new URL(`./${file}`, import.meta.url), "utf-8");
      const restoreBody = src.slice(src.indexOf("export async function restoreEl"));
      const restoreEnd = restoreBody.indexOf("\nexport ");
      const body = restoreEnd === -1 ? restoreBody : restoreBody.slice(0, restoreEnd);
      // Silent swallows forbidden; value probes (.catch(() => false/null)) allowed.
      expect(body).not.toContain(".catch(() => undefined)");
      expect(body).toContain("throw new Error");
    }
  });
});
