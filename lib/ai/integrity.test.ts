import { describe, expect, it } from "vitest";
import { generateDeterministicPlan } from "./planner";
import { synthesizeGuidebook, GuidebookIntegrityError } from "./synthesizer";
import type { SiteDiscoveryContext } from "./planner";

const CTX: SiteDiscoveryContext = {
  siteUrl: "https://guide.test/wp-admin",
  adminUrl: "https://guide.test/wp-admin/",
  adminMenus: [],
  detectedComponents: ["elementor"],
  postTypes: [],
};

function withFullGuide<T>(fn: () => T): T {
  const prevFull = process.env.GUIDEBOOK_FULL_GUIDE;
  const prevExtra = process.env.ELEMENTOR_TASKS_EXTRA;
  const prevScope = process.env.GUIDEBOOK_SECTION_SCOPE;
  process.env.GUIDEBOOK_FULL_GUIDE = "1";
  process.env.ELEMENTOR_TASKS_EXTRA = "1";
  process.env.GUIDEBOOK_SECTION_SCOPE = "guide";
  try {
    return fn();
  } finally {
    if (prevFull === undefined) delete process.env.GUIDEBOOK_FULL_GUIDE;
    else process.env.GUIDEBOOK_FULL_GUIDE = prevFull;
    if (prevExtra === undefined) delete process.env.ELEMENTOR_TASKS_EXTRA;
    else process.env.ELEMENTOR_TASKS_EXTRA = prevExtra;
    if (prevScope === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
    else process.env.GUIDEBOOK_SECTION_SCOPE = prevScope;
  }
}

function executedSteps(plan: ReturnType<typeof generateDeterministicPlan>) {
  return plan.sections.flatMap((section) => section.steps).map((step) => ({
    step,
    success: true as const,
    screenshotUrl: `https://img/${step.id}.png`,
    pageTitle: step.title,
    currentUrl: step.urlPath,
    evidence: { buttons: [], headings: [], tableRows: [], tabs: [] as string[] },
  }));
}

describe("missing core figures", () => {
  it("marks a stalled capture as retryable and keeps the book for repair", async () => {
    const error = await withFullGuide(async () => {
      const plan = generateDeterministicPlan("test", CTX);
      const executed = executedSteps(plan).map((step) =>
        step.step.id === "el6-remove-section"
          ? {
              ...step,
              success: false as const,
              screenshotUrl: undefined,
              exclusionReason: "Screenshot capture timed out due to page rendering delay.",
            }
          : step,
      );
      try {
        await synthesizeGuidebook(plan, executed, CTX);
        return null;
      } catch (caught) {
        return caught as GuidebookIntegrityError;
      }
    });

    expect(error).toBeInstanceOf(GuidebookIntegrityError);
    expect(error?.code).toBe("guidebook_missing_figures");
    // A stalled renderer is worth another run.
    expect(error?.retryable).toBe(true);
    // The book still exists so the operator can repair the one figure.
    expect(error?.guidebook?.markdown).toContain("## 11. Add and Remove Sections");
    expect(error?.guidebook?.markdown).toContain("Screenshot missing");
  });

  it("does not retry a figure that can never be captured", async () => {
    const error = await withFullGuide(async () => {
      const plan = generateDeterministicPlan("test", CTX);
      const executed = executedSteps(plan).map((step) =>
        step.step.id === "section-pages-directory"
          ? {
              ...step,
              success: false as const,
              screenshotUrl: undefined,
              exclusionReason: "WordPress blocked access to this admin screen.",
            }
          : step,
      );
      try {
        await synthesizeGuidebook(plan, executed, CTX);
        return null;
      } catch (caught) {
        return caught as GuidebookIntegrityError;
      }
    });

    expect(error?.code).toBe("guidebook_missing_figures");
    expect(error?.retryable).toBe(false);
  });
});
