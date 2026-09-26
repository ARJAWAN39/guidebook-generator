import { describe, it, expect } from "vitest";
import { generateDeterministicPlan, type SiteDiscoveryContext } from "./planner";
import { synthesizeGuidebook, synthesizeWithTemplate } from "./synthesizer";
import type { ExecutedStep } from "./synthesizer";

const context: SiteDiscoveryContext = {
  siteUrl: "https://example.test",
  frontendUrl: "https://example.test/",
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

describe("Section 5 click-path screenshots (Elementor first, per sidebar order)", () => {
  it("embeds figures for Visit Site, arrival, shortcut, and All Pages even when the LLM renames the frontend steps", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const planSteps = plan.sections.flatMap((s) => s.steps);
    const executed = executedFor(planSteps, {
      "step-1": { title: "Go to the live website from the dashboard" },
      "step-3": { title: "Open the page builder from the frontend toolbar" },
    });

    const guidebook = synthesizeWithTemplate(plan, executed, context);

    const s61 = sectionRange(guidebook.markdown, "### 5.1", "### 5.2");
    const sArrival = sectionRange(guidebook.markdown, "### 5.2", "### 5.3");
    const s62 = sectionRange(guidebook.markdown, "### 5.3", "### 5.4");
    const s63 = sectionRange(guidebook.markdown, "### 5.4", "### 5.5");
    expect(s61).toContain("![Figure");
    expect(sArrival).toContain("![Figure");
    expect(sArrival).toContain("Arrival Check");
    expect(s62).toContain("![Figure");
    expect(s63).toContain("![Figure");
    expect(s61 + sArrival + s62 + s63).not.toContain("Screenshot missing");
  });

  it("warns explicitly when frontend evidence is missing instead of showing wrong figures", () => {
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

    const s61 = sectionRange(guidebook.markdown, "### 5.1", "### 5.2");
    const sArrival = sectionRange(guidebook.markdown, "### 5.2", "### 5.3");
    const s62 = sectionRange(guidebook.markdown, "### 5.3", "### 5.4");
    expect(s61).toContain("Screenshot missing");
    expect(s61).not.toContain("![Figure");
    expect(sArrival).toContain("Screenshot missing");
    expect(s62).toContain("Screenshot missing");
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

    const s61 = sectionRange(guidebook.markdown, "### 5.1", "### 5.2");
    expect(s61).toContain("![Figure");
    expect(s61).toContain(`step-1-full.png`);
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

  it("never substitutes an SEO plugin screen for the dashboard figure", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const planSteps = plan.sections.flatMap((s) => s.steps);
    const dashboardStep = planSteps.find((st) => st.title === "Main WordPress Dashboard Overview");
    expect(dashboardStep).toBeDefined();
    const seoStep = planSteps.find((st) => /SEO Meta Tags/i.test(st.title));
    expect(seoStep).toBeDefined();
    const executed: ExecutedStep[] = planSteps.map((st) => {
      // Dashboard capture failed; SEO step captured a Yoast-style admin page
      // whose URL contains "dashboard" (admin.php?page=wpseo_dashboard).
      if (st.id === dashboardStep!.id) {
        return { step: st, success: false, pageTitle: st.title, currentUrl: `https://example.test/wp-admin/${st.urlPath}` };
      }
      if (st.id === seoStep!.id) {
        return {
          step: { ...st, urlPath: "admin.php?page=wpseo_dashboard" },
          screenshotUrl: "https://storage.example.test/scans/abc/screens/yoast.png",
          success: true as const,
          pageTitle: "SEO Settings ‹ Example — WordPress",
          currentUrl: "https://example.test/wp-admin/admin.php?page=wpseo_dashboard",
        };
      }
      return {
        step: st,
        screenshotUrl: `https://storage.example.test/scans/abc/screens/${st.id}.png`,
        success: true as const,
        pageTitle: st.title,
        currentUrl: `https://example.test/wp-admin/${st.urlPath}`,
      };
    });

    const guidebook = synthesizeWithTemplate(plan, executed, context);

    const dashSection = sectionRange(
      guidebook.markdown,
      "### Understanding the Control Room Layout",
      "## 5.",
    );
    // Honest warning instead of the Yoast screenshot under a Dashboard caption.
    expect(dashSection).toContain("Screenshot missing");
    expect(dashSection).not.toContain("yoast.png");
  });
});

describe("GUIDEBOOK_LLM_SYNTHESIS kill-switch", () => {
  it("runs the deterministic path when set to 0, identical in shape to the template path", async () => {
    const old = process.env.GUIDEBOOK_LLM_SYNTHESIS;
    process.env.GUIDEBOOK_LLM_SYNTHESIS = "0";
    try {
      const plan = generateDeterministicPlan("Elementor guide", context);
      const planSteps = plan.sections.flatMap((s) => s.steps);
      const executed: ExecutedStep[] = planSteps.slice(0, 3).map((st, i) => ({
        step: st,
        screenshotUrl: `https://storage.example.test/scans/abc/screens/step-${i + 1}.png`,
        success: true as const,
        pageTitle: st.title,
        currentUrl: `https://example.test/wp-admin/${st.urlPath}`,
      }));
      const guidebook = await synthesizeGuidebook(plan, executed, context, undefined);
      expect(guidebook.markdown).toContain("# WEBSITE HANDBOOK");
      expect(guidebook.markdown).toContain("![Figure");
    } finally {
      if (old === undefined) delete process.env.GUIDEBOOK_LLM_SYNTHESIS;
      else process.env.GUIDEBOOK_LLM_SYNTHESIS = old;
    }
  });
});

describe("Sidebar-ordered chapters", () => {
  it("puts Elementor first and follows detected menu order instead of hardcoded sequence", () => {
    const menuContext: SiteDiscoveryContext = {
      ...context,
      adminMenus: [
        { title: "Menus", url: "nav-menus.php" },
        { title: "Media", url: "upload.php" },
        { title: "Pages", url: "edit.php?post_type=page" },
      ],
    };
    const plan = generateDeterministicPlan("Elementor guide", menuContext);
    const executed = executedFor(plan.sections.flatMap((s) => s.steps));
    const guidebook = synthesizeWithTemplate(plan, executed, menuContext);

    const pagesAt = guidebook.markdown.indexOf("## 5. Standard Pages & Visual Page Builder (Elementor)");
    const menusAt = guidebook.markdown.indexOf("## 6. Site Navigation & Header/Footer Menus");
    const mediaAt = guidebook.markdown.indexOf("## 7. Media Asset Management & Image Guidelines");
    expect(pagesAt).toBeGreaterThanOrEqual(0);
    // Menus menu (rank 0) beats Media menu (rank 1); unmatched chapters trail.
    expect(menusAt).toBeGreaterThan(pagesAt);
    expect(mediaAt).toBeGreaterThan(menusAt);
    // Dashboard roadmap names the detected menus in order.
    expect(guidebook.markdown).toContain("Your menus, top to bottom: Menus, Media, Pages.");
  });
});

describe("No hardcoded client brands", () => {
  it("keeps deterministic plan steps brand-neutral", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const text = JSON.stringify(plan.sections.flatMap((s) => s.steps));
    expect(text).not.toMatch(/tms plus/i);
    expect(text).not.toMatch(/honda/i);
  });

  it("keeps synthesized guidebooks brand-neutral", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const executed = executedFor(plan.sections.flatMap((s) => s.steps));
    const guidebook = synthesizeWithTemplate(plan, executed, context);
    expect(guidebook.markdown).not.toMatch(/tms plus/i);
    expect(guidebook.markdown).not.toMatch(/honda/i);
  });
});
