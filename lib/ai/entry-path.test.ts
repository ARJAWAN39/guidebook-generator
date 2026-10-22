import { describe, it, expect } from "vitest";
import { ensureFrontendSteps, type SiteDiscoveryContext } from "./planner";
import { reviewGuidebookQuality } from "./quality-review";

const context: SiteDiscoveryContext = {
  siteUrl: "https://example.test",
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

  it("accepts the top admin bar and Elementor shortcut as the entry figures", async () => {
    const report = await reviewGuidebookQuality(
      {
        title: "Handbook",
        summary: "summary",
        markdown: [
          "# WEBSITE HANDBOOK",
          "### 6.1 Method 1 (Step 1): Navigating from Dashboard to Live Website (\"Visit Site\")",
          "![Figure 2.2 — WordPress Dashboard Top Admin Toolbar with Site Name and Visit Site](https://img/a.png)",
          "![Figure 3.3 — Live Public Website with Edit with Elementor Shortcut](https://img/b.png)",
        ].join("\n"),
        stepsCount: 2,
        readTimeMinutes: 1,
        archetype: "brochure",
        sections: [],
      },
      [],
    );
    expect(report.warnings.some((w) => /visit site/i.test(w))).toBe(false);
  });
});
