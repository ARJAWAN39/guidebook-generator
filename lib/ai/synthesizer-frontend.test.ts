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

describe("Combined guide (all 7 section files)", () => {
  const guideContext: SiteDiscoveryContext = {
    siteUrl: "https://example.test",
    adminUrl: "https://example.test/wp-admin/",
    siteTitle: "Example Site",
    adminMenus: [],
    detectedComponents: ["Elementor"],
    postTypes: [],
  };

  function guideExecuted(): { plan: ReturnType<typeof generateDeterministicPlan>; executed: ExecutedStep[] } {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    process.env.GUIDEBOOK_SECTION_SCOPE = "guide";
    try {
      const plan = generateDeterministicPlan("Elementor guide", guideContext);
      const steps = plan.sections.flatMap((s) => s.steps);
      const executed: ExecutedStep[] = steps.map((st, i) => ({
        step: st,
        screenshotUrl: `https://storage.example.test/scans/abc/screens/el11-${i}.png`,
        success: true,
        pageTitle: st.title,
        currentUrl: `https://example.test/wp-admin/${st.urlPath}`,
        evidence: { buttons: ["B"], headings: ["H"], tableRows: [], tabs: [] },
      }));
      return { plan, executed };
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
    }
  }

  function withScope<T>(scope: string, fn: () => T): T {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    process.env.GUIDEBOOK_SECTION_SCOPE = scope;
    try {
      return fn();
    } finally {
      if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
      else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
    }
  }

  it("embeds every section figure with evidence and nothing missing", () => {
    const { plan, executed } = guideExecuted();
    const guidebook = synthesizeWithTemplate(plan, executed, guideContext);

    expect(guidebook.markdown).toContain("DO NOT TOUCH");
    expect(guidebook.markdown).toContain("Figure 1 —");
    expect(guidebook.markdown).toContain("Figure 3.1 —");
    expect(guidebook.markdown).toContain("Figure 4.1 —");
    expect(guidebook.markdown).toContain("Figure 5.1 —");
    expect(guidebook.markdown).toContain("Figure 6.1 —");
    expect(guidebook.markdown).toContain("Figure 7.1 —");
    expect(guidebook.markdown).not.toContain("## Appendix");
    expect(guidebook.markdown).not.toContain("Screenshot missing");
  });

  it("shows simple-English missing notes when evidence failed", () => {
    const plan = withScope("elementor-responsive", () =>
      generateDeterministicPlan("Elementor guide", guideContext));
    const steps = plan.sections.flatMap((s) => s.steps);
    const failed: ExecutedStep[] = steps.map((st) => ({
      step: st,
      success: false,
      pageTitle: st.title,
      currentUrl: st.urlPath,
      evidenceQuality: "excluded" as const,
      exclusionReason: "Screenshot timed out due to page rendering delay.",
      evidence: { buttons: [], headings: [], tableRows: [], tabs: [] },
    }));

    const guidebook = synthesizeWithTemplate(plan, failed, guideContext);

    expect(guidebook.markdown).toContain("Screenshot missing");
    expect(guidebook.markdown).toContain("The page took too long to load, so the photo could not be taken.");
    expect(guidebook.markdown).not.toContain("screenshot_excluded");
  });

  it("accepts fullPageScreenshotUrl when the viewport screenshot is absent", () => {
    const plan = withScope("elementor-responsive", () =>
      generateDeterministicPlan("Elementor guide", guideContext));
    const steps = plan.sections.flatMap((s) => s.steps);
    const devices = steps.find((st) => st.id === "el11-devices");
    expect(devices).toBeDefined();
    const executed: ExecutedStep[] = [{
      step: devices!,
      fullPageScreenshotUrl: `https://storage.example.test/scans/abc/screens/devices-full.png`,
      success: true,
      pageTitle: devices!.title,
      currentUrl: `https://example.test/wp-admin/${devices!.urlPath}`,
    }];

    const guidebook = synthesizeWithTemplate(plan, executed, guideContext);

    expect(guidebook.markdown).toContain("![Figure");
    expect(guidebook.markdown).toContain(`devices-full.png`);
  });

  it("drops off-plan captures instead of appendix-dumping them", () => {
    const { plan } = guideExecuted();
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
    const { executed } = guideExecuted();
    const all: ExecutedStep[] = [
      ...executed,
      ...extraSteps.map((st, i) => ({
        step: st,
        screenshotUrl: `https://storage.example.test/scans/abc/screens/extra-${i}.png`,
        success: true as const,
        pageTitle: st.title,
        currentUrl: `https://example.test/wp-admin/${st.urlPath}`,
      })),
    ];

    const guidebook = synthesizeWithTemplate(plan, all, guideContext);

    expect(guidebook.markdown).not.toContain("## Appendix");
    expect(guidebook.markdown).not.toContain("extra-0.png");
    expect(guidebook.markdown).not.toContain("Media Library Grid");
    expect(guidebook.markdown).toContain("## 7. Responsive Mode Switcher");
  });
});

describe("Single figure pinning", () => {
  it("shows the devices figure for the el11-devices step, never a reused capture", () => {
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

      const idx = guidebook.markdown.indexOf("### 7.1");
      expect(idx).toBeGreaterThanOrEqual(0);
      const after = guidebook.markdown.slice(idx);
      expect(after).toContain("![Figure");
      expect(after).toContain(`el11-0.png`);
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
