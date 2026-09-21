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

describe("Section 6 frontend screenshots", () => {
  it("embeds figures in 6.1/6.2/6.3 even when the LLM renames the frontend steps", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const planSteps = plan.sections.flatMap((s) => s.steps);
    const executed = executedFor(planSteps, {
      "step-1": { title: "Go to the live website from the dashboard" },
      "step-2": { title: "Open the page builder from the frontend toolbar" },
    });

    const guidebook = synthesizeWithTemplate(plan, executed, context);

    const s61 = sectionRange(guidebook.markdown, "### 6.1", "### 6.2");
    const s62 = sectionRange(guidebook.markdown, "### 6.2", "### 6.3");
    const s63 = sectionRange(guidebook.markdown, "### 6.3", "### 6.4");
    expect(s61).toContain("![Figure");
    expect(s62).toContain("![Figure");
    expect(s63).toContain("![Figure");
    expect(s61 + s62 + s63).not.toContain("Screenshot missing");
  });

  it("reuses the dashboard screenshot for 6.1 and warns for 6.2 when frontend evidence is missing", () => {
    const plan = generateDeterministicPlan("Elementor guide", context);
    const planSteps = plan.sections.flatMap((s) => s.steps);
    // Drop the two frontend hover steps entirely (capture failed/skipped).
    const remaining = planSteps.filter(
      (st) => st.targetSelector !== "#wp-admin-bar-site-name" && st.targetSelector !== "#wp-admin-bar-elementor_edit",
    );
    // Keep only admin steps: no genuine frontend screenshot exists for 6.2 fallback.
    const adminOnly = remaining.filter((st) => !st.urlPath.startsWith("http"));
    const executed = executedFor(adminOnly);

    const guidebook = synthesizeWithTemplate(plan, executed, context);

    const s61 = sectionRange(guidebook.markdown, "### 6.1", "### 6.2");
    const s62 = sectionRange(guidebook.markdown, "### 6.2", "### 6.3");
    // 6.1 falls back to the dashboard screenshot (same top admin bar).
    expect(s61).toContain("![Figure");
    // 6.2 has no usable fallback: explicit warning instead of silent text-only.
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

    const s61 = sectionRange(guidebook.markdown, "### 6.1", "### 6.2");
    expect(s61).toContain("![Figure");
    expect(s61).toContain(`step-1-full.png`);
  });
});
