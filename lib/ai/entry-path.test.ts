import { describe, it, expect } from "vitest";
import { ensureFrontendSteps, normalizeCacheHoverSteps, generateDeterministicPlan, type AutomationPlan, type SiteDiscoveryContext } from "./planner";
import { matchScreenToPlanStep } from "./synthesizer";
import type { PlanStep } from "./planner";
import { reviewGuidebookQuality } from "./quality-review";

const context: SiteDiscoveryContext = {
  siteUrl: "https://example.test",
  frontendUrl: "https://example.test/",
  adminUrl: "https://example.test/wp-admin/",
  siteTitle: "Example Site",
  adminMenus: [{ title: "Pages", url: "edit.php?post_type=page" }],
  detectedComponents: ["Elementor"],
  postTypes: ["page", "post"],
};

describe("frontend entry-path backstop", () => {
  it("injects the Visit Site and Elementor shortcut steps into a stale plan", () => {
    const stale = [
      {
        title: "5. Standard Pages Directory & Publishing Controls",
        description: "Pages",
        steps: [
          {
            id: "step-9",
            stepNumber: 9,
            sectionTitle: "5. Standard Pages",
            title: "All Pages Directory & Status",
            instruction: "Open Pages.",
            urlPath: "edit.php?post_type=page",
            action: "navigate" as const,
            highlightSelectors: ["#the-list"],
            figureCaption: "Figure 9 — Pages",
          },
        ],
      },
    ];

    const upgraded = ensureFrontendSteps(stale, context);
    const all = upgraded.flatMap((s) => s.steps);
    expect(all.some((st) => st.targetSelector === "#wp-admin-bar-site-name")).toBe(true);
    expect(all.some((st) => (st.targetSelector || "").includes("wp-admin-bar-elementor"))).toBe(true);
    // Step numbers stay strictly sequential after injection.
    expect(all.map((st) => st.stepNumber)).toEqual(all.map((_, i) => i + 1));
  });

  it("leaves a plan that already has entry steps untouched", () => {
    const fresh = [
      {
        title: "1. Website Overview",
        description: "Overview",
        steps: [
          {
            id: "step-1",
            stepNumber: 1,
            sectionTitle: "1. Website Overview",
            title: "WordPress Admin Bar — Site Name & Visit Site Shortcut",
            instruction: "Hover the site title.",
            urlPath: "index.php",
            action: "hover" as const,
            targetSelector: "#wp-admin-bar-site-name",
            highlightSelectors: ["#wp-admin-bar-site-name"],
            figureCaption: "Figure 1",
          },
          {
            id: "step-2",
            stepNumber: 2,
            sectionTitle: "1. Website Overview",
            title: "Live Public Website — Edit with Elementor Action Shortcut",
            instruction: "Click Edit with Elementor.",
            urlPath: "https://example.test",
            action: "hover" as const,
            targetSelector: "[id^=\"wp-admin-bar-elementor_edit\"]",
            highlightSelectors: ["[id^=\"wp-admin-bar-elementor_edit\"]"],
            figureCaption: "Figure 2",
          },
        ],
      },
    ];

    expect(ensureFrontendSteps(fresh, context)).toEqual(fresh);
  });

  it("warns when method sections ship without screenshots", async () => {
    const report = await reviewGuidebookQuality(
      {
        title: "Handbook",
        summary: "summary",
        markdown: [
          "# WEBSITE HANDBOOK",
          "### 6.1 Method 1 (Step 1): Navigating from Dashboard to Live Website (\"Visit Site\")",
          "> ⚠️ **Screenshot missing:** the automated scan did not capture this screen.",
        ].join("\n"),
        stepsCount: 1,
        readTimeMinutes: 1,
        archetype: "brochure",
        sections: [],
      },
      [],
    );
    expect(report.warnings.some((w) => /without screenshots/i.test(w))).toBe(true);
    expect(report.warnings.some((w) => /visit site/i.test(w))).toBe(true);
  });

  it("plans the cache-purge step as a hover so it survives screenshot dedup", () => {
    const plan = generateDeterministicPlan("Cache guide", context);
    const cacheStep = plan.sections
      .flatMap((s) => s.steps)
      .find((st) => /cache purge/i.test(st.title));
    expect(cacheStep).toBeDefined();
    expect(cacheStep!.action).toBe("hover");
    expect(cacheStep!.targetSelector).toContain("litespeed");
  });

  it("normalizes LLM-planned cache navigate steps into hover steps", () => {
    const sections: AutomationPlan["sections"] = [
      {
        title: "Cache",
        description: "Cache",
        steps: [
          {
            id: "step-1",
            stepNumber: 1,
            sectionTitle: "Cache",
            title: "Purge the Cache",
            instruction: "Click Purge All.",
            urlPath: "index.php",
            action: "navigate",
            highlightSelectors: ["#wp-admin-bar-litespeed-menu"],
            figureCaption: "Figure 1",
          },
        ],
      },
    ];
    const normalized = normalizeCacheHoverSteps(sections);
    expect(normalized[0].steps[0].action).toBe("hover");
    expect(normalized[0].steps[0].targetSelector).toContain("litespeed");
  });

  it("points frontend entry steps at the site root even when the scan target is a login URL", () => {
    const loginContext: SiteDiscoveryContext = {
      ...context,
      siteUrl: "https://example.test/wp-login.php",
      frontendUrl: "https://example.test/",
    };
    const plan = generateDeterministicPlan("Elementor guide", loginContext);
    const steps = plan.sections.flatMap((s) => s.steps);
    // Arrival + toolbar-shortcut steps must point at the public site root,
    // never at the login URL the scan was created with. (The Visit Site
    // hover step itself correctly stays on index.php.)
    const entrySteps = steps.filter(
      (st) =>
        (st.targetSelector || "").includes("wp-admin-bar-elementor") ||
        st.title === "Live Public Website Homepage Arrival",
    );
    expect(entrySteps.length).toBeGreaterThanOrEqual(2);
    for (const st of entrySteps) {
      expect(st.urlPath).toBe("https://example.test/");
    }
  });
});

describe("matchScreenToPlanStep", () => {
  const planSteps: PlanStep[] = [
    {
      id: "step-1", stepNumber: 1, sectionTitle: "Overview",
      title: "WordPress Admin Bar — Site Name & Visit Site Shortcut",
      instruction: "Hover.", urlPath: "index.php", action: "hover",
      highlightSelectors: [], figureCaption: "Figure 1",
    },
    {
      id: "step-2", stepNumber: 2, sectionTitle: "Overview",
      title: "Live Public Website Homepage Arrival",
      instruction: "View.", urlPath: "https://example.test/", action: "navigate",
      highlightSelectors: [], figureCaption: "Figure 2",
    },
    {
      id: "step-11", stepNumber: 11, sectionTitle: "Dashboard",
      title: "Main WordPress Dashboard Overview",
      instruction: "Use the sidebar.", urlPath: "index.php", action: "navigate",
      highlightSelectors: [], figureCaption: "Figure 11",
    },
  ];

  it("matches the dashboard screen to the dashboard step, not the earlier Visit Site step", () => {
    const used = new Set<string>();
    const visit = matchScreenToPlanStep(
      { id: "s1", title: "WordPress Admin Bar — Site Name & Visit Site Shortcut", url: "https://example.test/wp-admin/index.php" },
      planSteps, used,
    );
    expect(visit.id).toBe("step-1");
    const dash = matchScreenToPlanStep(
      { id: "s2", title: "Main WordPress Dashboard Overview", url: "https://example.test/wp-admin/index.php" },
      planSteps, used,
    );
    expect(dash.id).toBe("step-11");
  });

  it("never lets the homepage-root step swallow admin screens", () => {
    const used = new Set<string>();
    const widget = matchScreenToPlanStep(
      { id: "s3", title: "Something Renamed By Review", url: "https://example.test/wp-admin/post.php?post=165&action=elementor" },
      planSteps, used,
    );
    expect(widget.id).not.toBe("step-2");
  });

  it("falls back to a unique generic step when nothing matches", () => {
    const used = new Set<string>();
    const mystery = matchScreenToPlanStep(
      { id: "s9", title: "Mystery Plugin Screen", url: "https://example.test/wp-admin/admin.php?page=mystery" },
      planSteps, used,
    );
    expect(mystery.id).toBe("s9");
    expect(mystery.title).toBe("Mystery Plugin Screen");
  });
});
