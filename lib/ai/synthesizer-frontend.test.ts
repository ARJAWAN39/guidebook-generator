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

describe("Section 3 entry-path screenshots", () => {
  it("embeds figures for Visit Site, arrival, shortcut, and All Pages even when the LLM renames the frontend steps", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const planSteps = plan.sections.flatMap((s) => s.steps);
    const executed = executedFor(planSteps, {
      "step-1": { title: "Go to the live website from the dashboard" },
      "step-3": { title: "Open the page builder from the frontend toolbar" },
    });

    const guidebook = synthesizeWithTemplate(plan, executed, context);

    const s31 = sectionRange(guidebook.markdown, "### 3.1", "### 3.2");
    const s32 = sectionRange(guidebook.markdown, "### 3.2", "### 3.3");
    const s33 = sectionRange(guidebook.markdown, "### 3.3", "### 3.4");
    const s34 = sectionRange(guidebook.markdown, "### 3.4", "## 4.");
    expect(s31).toContain("![Figure");
    expect(s32).toContain("![Figure");
    expect(s33).toContain("![Figure");
    expect(s34).toContain("![Figure");
    expect(s31 + s32 + s33 + s34).not.toContain("Screenshot missing");
  });

  it("warns explicitly for 3.1/3.2/3.3 when frontend evidence is missing", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const planSteps = plan.sections.flatMap((s) => s.steps);
    // Drop the frontend steps entirely (capture failed/skipped).
    const remaining = planSteps.filter(
      (st) =>
        st.targetSelector !== "#wp-admin-bar-site-name" &&
        !(st.targetSelector || "").includes("wp-admin-bar-elementor") &&
        st.title !== "Live Public Website Homepage Arrival",
    );
    // Keep only admin steps: no genuine frontend screenshot exists for fallbacks.
    const adminOnly = remaining.filter((st) => !st.urlPath.startsWith("http"));
    const executed = executedFor(adminOnly);

    const guidebook = synthesizeWithTemplate(plan, executed, context);

    const s31 = sectionRange(guidebook.markdown, "### 3.1", "### 3.2");
    const s32 = sectionRange(guidebook.markdown, "### 3.2", "### 3.3");
    const s33 = sectionRange(guidebook.markdown, "### 3.3", "### 3.4");
    // No misleading reuse: explicit warnings instead of wrong figures.
    expect(s31).toContain("Screenshot missing");
    expect(s31).not.toContain("![Figure");
    expect(s32).toContain("Screenshot missing");
    expect(s33).toContain("Screenshot missing");
  });

  it("accepts fullPageScreenshotUrl when the viewport screenshot is absent", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const planSteps = plan.sections.flatMap((s) => s.steps);
    const executed: ExecutedStep[] = planSteps.map((st, i) => ({
      step: st,
      fullPageScreenshotUrl: `https://storage.example.test/scans/abc/screens/step-${i + 1}-full.png`,
      success: true,
      pageTitle: st.title,
      currentUrl: `https://example.test/wp-admin/${st.urlPath}`,
    }));

    const guidebook = synthesizeWithTemplate(plan, executed, context);

    const s31 = sectionRange(guidebook.markdown, "### 3.1", "### 3.2");
    expect(s31).toContain("![Figure");
    expect(s31).toContain(`step-1-full.png`);
  });

  it("embeds every leftover capture in the appendix in click order", () => {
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

    expect(guidebook.markdown).toContain("## Appendix — Additional Step-by-Step Captures");
    const appendix = guidebook.markdown.slice(guidebook.markdown.indexOf("## Appendix"));
    expect(appendix).toContain("extra-0.png");
    expect(appendix).toContain("extra-1.png");
    expect(appendix).toContain("Appearance Widgets Panel");
    expect(appendix).toContain("General Site Settings");
    // Click order preserved: widgets captured before settings.
    expect(appendix.indexOf("extra-0.png")).toBeLessThan(appendix.indexOf("extra-1.png"));
    // No silent drops: every usable evidence URL is embedded somewhere.
    for (const step of executed) {
      if (step.screenshotUrl) expect(guidebook.markdown).toContain(step.screenshotUrl);
    }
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

    const sec2b = sectionRange(
      guidebook.markdown,
      "### Understanding the WordPress Control Room Layout",
      "## 3.",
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
