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

describe("Widget panel only (section-3-elementor-10.ts)", () => {
  const el10Context: SiteDiscoveryContext = {
    siteUrl: "https://example.test",
    adminUrl: "https://example.test/wp-admin/",
    siteTitle: "Example Site",
    adminMenus: [],
    detectedComponents: ["Elementor"],
    postTypes: [],
  };

  function el10Executed(): { plan: ReturnType<typeof generateDeterministicPlan>; executed: ExecutedStep[] } {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    process.env.GUIDEBOOK_SECTION_SCOPE = "elementor-widgets";
    try {
      const plan = generateDeterministicPlan("Elementor guide", el10Context);
      const steps = plan.sections.flatMap((s) => s.steps);
      const executed: ExecutedStep[] = steps.map((st, i) => ({
        step: st,
        screenshotUrl: `https://storage.example.test/scans/abc/screens/el10-${i}.png`,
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

  it("embeds tabs, globals, search, and grid figures with evidence", () => {
    const { plan, executed } = el10Executed();
    const guidebook = synthesizeWithTemplate(plan, executed, el10Context);

    expect(guidebook.markdown).toContain("## 5. Widget Panel (Left Sidebar)");
    expect(guidebook.markdown).toContain("![Figure");
    expect(guidebook.markdown).not.toContain("## 4. Elementor Editor Overview");
    expect(guidebook.markdown).not.toContain("## Appendix");
    expect(guidebook.markdown).not.toContain("Screenshot missing");
    expect(guidebook.markdown).toContain("### 5.1 Search Box");
    expect(guidebook.markdown).toContain("### 5.2 Widget Grid");
    expect(guidebook.markdown).toContain("Figure 5.1 —");
    expect(guidebook.markdown).toContain("Figure 5.2 —");
    expect(guidebook.markdown).not.toContain("Globals");
  });

  it("shows simple-English missing notes when panel evidence failed", () => {
    const plan = withScope("elementor-widgets", () =>
      generateDeterministicPlan("Elementor guide", el10Context));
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

    const guidebook = synthesizeWithTemplate(plan, failed, el10Context);

    expect(guidebook.markdown).toContain("Screenshot missing");
    expect(guidebook.markdown).toContain("The page took too long to load, so the photo could not be taken.");
    expect(guidebook.markdown).not.toContain("screenshot_excluded");
  });

  it("accepts fullPageScreenshotUrl when the viewport screenshot is absent", () => {
    const plan = withScope("elementor-widgets", () =>
      generateDeterministicPlan("Elementor guide", el10Context));
    const steps = plan.sections.flatMap((s) => s.steps);
    const search = steps.find((st) => st.id === "el10-search");
    expect(search).toBeDefined();
    const executed: ExecutedStep[] = [{
      step: search!,
      fullPageScreenshotUrl: `https://storage.example.test/scans/abc/screens/search-full.png`,
      success: true,
      pageTitle: search!.title,
      currentUrl: `https://example.test/wp-admin/${search!.urlPath}`,
    }];

    const guidebook = synthesizeWithTemplate(plan, executed, el10Context);

    expect(guidebook.markdown).toContain("![Figure");
    expect(guidebook.markdown).toContain(`search-full.png`);
  });

  it("drops non-el10 captures instead of appendix-dumping them", () => {
    const { plan } = el10Executed();
    const planSteps = plan.sections.flatMap((s) => s.steps);
    const extraSteps: ExecutedStep["step"][] = [
      {
        id: "el1-add",
        stepNumber: 901,
        sectionTitle: "4. Elementor Editor Overview",
        title: "Top Bar — Add Element",
        instruction: "Look at the + button.",
        urlPath: "post.php?post=24&action=elementor",
        action: "screenshot" as const,
        highlightSelectors: ["header button[aria-label='Add Element']"],
        labels: ["Add Element"],
        figureCaption: "Figure — Add Element",
      },
    ];
    const { executed } = el10Executed();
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

    const guidebook = synthesizeWithTemplate(plan, all, el10Context);

    expect(guidebook.markdown).not.toContain("## Appendix");
    expect(guidebook.markdown).not.toContain("extra-0.png");
    expect(guidebook.markdown).not.toContain("Top Bar — Add Element");
    expect(guidebook.markdown).toContain("## 5. Widget Panel (Left Sidebar)");
  });
});

describe("Search-box figure", () => {
  it("shows the search figure for the el10-search step, never a reused capture", () => {
    const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
    process.env.GUIDEBOOK_SECTION_SCOPE = "elementor-widgets";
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
      const search = planSteps.find((s) => s.id === "el10-search");
      expect(search).toBeDefined();
      const executed: ExecutedStep[] = planSteps.map((st, i) => ({
        step: st,
        screenshotUrl: `https://storage.example.test/scans/abc/screens/el10-${i}.png`,
        success: true,
        pageTitle: st.title,
        currentUrl: `https://example.test/wp-admin/${st.urlPath}`,
        evidence: { buttons: ["B"], headings: ["H"], tableRows: [], tabs: [] },
      }));
      const guidebook = synthesizeWithTemplate(plan, executed, elCtx);

      const idx = guidebook.markdown.indexOf("Search");
      expect(idx).toBeGreaterThanOrEqual(0);
      const after = guidebook.markdown.slice(idx);
      expect(after).toContain("![Figure");
      expect(after).toContain(`el10-2.png`);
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
