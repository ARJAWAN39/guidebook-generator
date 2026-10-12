import { describe, it, expect } from "vitest";
import { generateDeterministicPlan, type SiteDiscoveryContext } from "./planner";
import { synthesizeWithTemplate } from "./synthesizer";
import type { ExecutedStep } from "./synthesizer";

const context: SiteDiscoveryContext = {
  siteUrl: "https://example.test",
  adminUrl: "https://example.test/wp-admin/",
  siteTitle: "Example Site",
  adminMenus: [
    { title: "Pages", url: "edit.php?post_type=page" },
    { title: "Media", url: "upload.php" },
  ],
  detectedComponents: ["Elementor"],
  postTypes: ["page", "post"],
};

function executedFor(planSteps: ExecutedStep["step"][], overrides: Record<string, Partial<ExecutedStep["step"]>> = {}): ExecutedStep[] {
  return planSteps.map((st, i) => ({
    step: { ...st, ...(overrides[st.id] || {}) },
    screenshotUrl: `https://storage.example.test/scans/abc/screens/step-${i + 1}.png`,
    success: true,
    pageTitle: st.title,
    currentUrl: `https://example.test/wp-admin/${st.urlPath}`,
    evidence: {
      buttons: ["Save"],
      headings: ["Heading"],
      tableRows: [],
      tabs: [],
    },
  }));
}

function sectionRange(markdown: string, from: string, to: string): string {
  const start = markdown.indexOf(from);
  const end = markdown.indexOf(to, start + 1);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return markdown.slice(start, end);
}

describe("Welcome plus el3 guide (two entry list)", () => {
  it("renders welcome plus el3 missing notes with no el3 evidence", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const planSteps = plan.sections.flatMap((s) => s.steps);
    const executed = executedFor(planSteps);

    const guidebook = synthesizeWithTemplate(plan, executed, context);

    expect(guidebook.markdown).toContain("DO NOT TOUCH");
    expect(guidebook.markdown).toContain("## 8. Edit Text Inline");
    expect(guidebook.markdown).toContain("Screenshot missing");
    expect(guidebook.markdown).not.toContain("![Figure");
    expect(guidebook.markdown).not.toContain("## Appendix");
    expect(guidebook.sections).toHaveLength(2);
  });

  it("drops everything silently with no takes to claim it", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const planSteps = plan.sections.flatMap((s) => s.steps);
    const failed: ExecutedStep[] = planSteps.map((st) => ({
      step: st,
      success: false,
      pageTitle: st.title,
      currentUrl: st.urlPath,
      evidenceQuality: "excluded" as const,
      exclusionReason: "Screenshot timed out due to page rendering delay.",
      evidence: { buttons: [], headings: [], tableRows: [], tabs: [] },
    }));

    const guidebook = synthesizeWithTemplate(plan, failed, context);

    expect(guidebook.markdown).toContain("DO NOT TOUCH");
    expect(guidebook.markdown).toContain("## 8. Edit Text Inline");
    expect(guidebook.markdown).toContain("Screenshot missing");
    expect(guidebook.markdown).not.toContain("screenshot_excluded");
  });

  it("ignores fullPage screenshots with no takes to claim them", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const planSteps = plan.sections.flatMap((s) => s.steps);
    const step = planSteps[0];
    const executed: ExecutedStep[] = [{
      step,
      fullPageScreenshotUrl: `https://storage.example.test/scans/abc/screens/step-1-full.png`,
      success: true,
      pageTitle: step.title,
      currentUrl: `https://example.test/wp-admin/${step.urlPath}`,
    }];

    const guidebook = synthesizeWithTemplate(plan, executed, context);

    expect(guidebook.markdown).toContain("## 8. Edit Text Inline");
    expect(guidebook.markdown).toContain("Screenshot missing");
    expect(guidebook.markdown).not.toContain("![Figure");
    expect(guidebook.markdown).not.toContain(`step-1-full.png`);
  });

  it("drops off-plan captures instead of appendix-dumping them", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const planSteps = plan.sections.flatMap((s) => s.steps);
    const extraSteps: ExecutedStep["step"][] = [
      {
        id: "step-extra-media",
        stepNumber: 901,
        sectionTitle: "Media",
        title: "Media Library Grid",
        instruction: "Open the media library.",
        urlPath: "upload.php",
        action: "navigate" as const,
        highlightSelectors: ["#the-list"],
        labels: ["Media Grid"],
        figureCaption: "Figure — Media",
      },
    ];
    const executed: ExecutedStep[] = [
      ...executedFor(planSteps),
      ...extraSteps.map((st, i) => ({
        step: st,
        screenshotUrl: `https://storage.example.test/scans/abc/screens/extra-${i}.png`,
        success: true as const,
        pageTitle: st.title,
        currentUrl: `https://example.test/wp-admin/${st.urlPath}`,
      })),
    ];

    const guidebook = synthesizeWithTemplate(plan, executed, context);

    expect(guidebook.markdown).not.toContain("## Appendix");
    expect(guidebook.markdown).not.toContain("extra-0.png");
    expect(guidebook.markdown).not.toContain("Media Library Grid");
    expect(guidebook.markdown).toContain("DO NOT TOUCH");
    expect(guidebook.markdown).toContain("## 8. Edit Text Inline");
  });
});

describe("Unclaimed evidence stays out", () => {
  it("el11 evidence with no takes renders welcome plus el3 notes", () => {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    process.env.GUIDEBOOK_SECTION_SCOPE = "elementor-responsive";
    try {
      const elCtx: SiteDiscoveryContext = {
        siteUrl: "https://example.test",
        adminUrl: "https://example.test/wp-admin/",
        siteTitle: "Example Site",
        adminMenus: [],
        detectedComponents: ["Elementor"],
        postTypes: [],
      };
      const plan = generateDeterministicPlan("Elementor guide", elCtx);
      const planSteps = plan.sections.flatMap((s) => s.steps);
      const devices = planSteps.find((s) => s.id === "el11-devices");
      expect(devices).toBeDefined();
      const executed: ExecutedStep[] = planSteps.map((st, i) => ({
        step: st,
        screenshotUrl: `https://storage.example.test/scans/abc/screens/el11-${i}.png`,
        success: true,
        pageTitle: st.title,
        currentUrl: `https://example.test/wp-admin/${st.urlPath}`,
        evidence: { buttons: ["B"], headings: ["H"], tableRows: [], tabs: [] },
      }));
      const guidebook = synthesizeWithTemplate(plan, executed, elCtx);

      expect(guidebook.markdown).toContain("DO NOT TOUCH");
      expect(guidebook.markdown).toContain("## 8. Edit Text Inline");
      expect(guidebook.markdown).toContain("Screenshot missing");
      expect(guidebook.markdown).not.toContain("### 7.1");
      expect(guidebook.markdown).not.toContain("![Figure");
      expect(guidebook.markdown).not.toContain(`el11-0.png`);
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
    }
  });
});

describe("Dashboard pin across plan sources", () => {
  it("pins an LLM-renamed dashboard step to sidebar + top bar only", async () => {
    const { pinDashboardHighlights } = await import("./planner");
    const llmStyle = {
      id: "step-9",
      stepNumber: 9,
      sectionTitle: "Dashboard Overview",
      title: "Dashboard Overview",
      instruction: "Tour the dashboard.",
      urlPath: "index.php",
      action: "navigate" as const,
      highlightSelectors: ["#save_draft", "#dashboard-widgets"],
      labels: ["Save Draft", "Widgets"],
      figureCaption: "Figure 9 — Dashboard Overview",
    };
    const visitSite = {
      ...llmStyle,
      id: "step-2",
      title: "WordPress Admin Bar — Site Name & Visit Site Shortcut",
      targetSelector: "#wp-admin-bar-site-name",
      highlightSelectors: ["#wp-admin-bar-site-name", "#wp-admin-bar-view-site"],
      labels: ["Site Name", "Visit Site Shortcut"],
    };
    const out = pinDashboardHighlights([visitSite, llmStyle]);
    // Visit-Site hover untouched.
    expect(out[0].highlightSelectors).toContain("#wp-admin-bar-site-name");
    expect(out[0].preferPlanHighlights).toBeUndefined();
    // Dashboard forced to curated targets: no Save Draft.
    expect(out[1].highlightSelectors).toEqual(["#adminmenu", "#wpadminbar"]);
    expect(out[1].labels).toEqual(["Navigation Sidebar", "Top Admin Toolbar"]);
    expect(out[1].preferPlanHighlights).toBe(true);
  });
});
