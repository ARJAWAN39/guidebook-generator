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

describe("Section 2 only (section-2.ts)", () => {
  it("embeds login and dashboard figures with evidence and nothing else", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const planSteps = plan.sections.flatMap((s) => s.steps);
    const executed = executedFor(planSteps);

    const guidebook = synthesizeWithTemplate(plan, executed, context);

    expect(guidebook.markdown).toContain("## 2. System Access & WordPress Control Room");
    expect(guidebook.markdown).toContain("Figure 1 —");
    expect(guidebook.markdown).toContain("Figure 2 —");
    expect(guidebook.markdown).not.toContain("Figure 3.");
    expect(guidebook.markdown).not.toContain("## Appendix");
    expect(guidebook.markdown).not.toContain("Screenshot missing");
  });

  it("shows simple-English missing notes when login/dashboard evidence failed", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const planSteps = plan.sections.flatMap((s) => s.steps);
    const failed: ExecutedStep[] = planSteps
      .filter((st) => /login|dashboard/i.test(`${st.title} ${st.urlPath}`))
      .map((st) => ({
        step: st,
        success: false,
        pageTitle: st.title,
        currentUrl: st.urlPath,
        evidenceQuality: "excluded" as const,
        exclusionReason: "Screenshot timed out due to page rendering delay.",
        evidence: { buttons: [], headings: [], tableRows: [], tabs: [] },
      }));

    const guidebook = synthesizeWithTemplate(plan, failed, context);

    expect(guidebook.markdown).toContain("Screenshot missing");
    expect(guidebook.markdown).toContain("The page took too long to load, so the photo could not be taken.");
    expect(guidebook.markdown).not.toContain("screenshot_excluded");
  });

  it("accepts fullPageScreenshotUrl when the viewport screenshot is absent", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const planSteps = plan.sections.flatMap((s) => s.steps);
    const login = planSteps.find((st) => /login/i.test(`${st.title} ${st.urlPath}`));
    expect(login).toBeDefined();
    const executed: ExecutedStep[] = [{
      step: login!,
      fullPageScreenshotUrl: `https://storage.example.test/scans/abc/screens/login-full.png`,
      success: true,
      pageTitle: login!.title,
      currentUrl: `https://example.test/wp-admin/${login!.urlPath}`,
    }];

    const guidebook = synthesizeWithTemplate(plan, executed, context);

    expect(guidebook.markdown).toContain("![Figure");
    expect(guidebook.markdown).toContain(`login-full.png`);
  });

  it("drops non-section-2 captures instead of appendix-dumping them", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const planSteps = plan.sections.flatMap((s) => s.steps);
    const extraSteps: ExecutedStep["step"][] = [
      {
        id: "step-extra-widgets",
        stepNumber: 900,
        sectionTitle: "Appearance",
        title: "Appearance Widgets Panel",
        instruction: "Drag widgets into sidebars.",
        urlPath: "widgets.php",
        action: "navigate",
        highlightSelectors: ["#widgets-right"],
        labels: ["Sidebar Panel"],
        figureCaption: "Figure — Appearance Widgets Panel",
      },
      {
        id: "step-extra-settings",
        stepNumber: 901,
        sectionTitle: "Settings",
        title: "General Site Settings",
        instruction: "Edit the site title and tagline.",
        urlPath: "options-general.php",
        action: "navigate",
        highlightSelectors: ["#blogname"],
        labels: ["Site Title Field"],
        figureCaption: "Figure — General Site Settings",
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
    expect(guidebook.markdown).not.toContain("Appearance Widgets Panel");
    expect(guidebook.markdown).toContain("Figure 1 —");
  });
});

describe("Section 2 control-room screenshot", () => {
  it("shows sidebar + top bar in one dashboard figure, never a reused capture", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const planSteps = plan.sections.flatMap((s) => s.steps);
    const dashboard = planSteps.find((s) => s.title === "Main WordPress Dashboard Overview");
    expect(dashboard).toBeDefined();
    // Curated targets pinned: runner must not swap in AI-guessed controls.
    expect(dashboard?.preferPlanHighlights).toBe(true);
    expect(dashboard?.highlightSelectors).toContain("#adminmenu");
    expect(dashboard?.highlightSelectors).toContain("#wpadminbar");
    const executed = executedFor(planSteps);
    const guidebook = synthesizeWithTemplate(plan, executed, context);

    const sec2b = guidebook.markdown.slice(
      guidebook.markdown.indexOf("### Understanding the WordPress Control Room Layout"),
    );
    const dashIdx = planSteps.indexOf(dashboard!);
    expect(sec2b).toContain("![Figure");
    expect(sec2b).toContain(`step-${dashIdx + 1}.png`);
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
