import { describe, it, expect } from "vitest";
import { generateDeterministicPlan } from "../ai/planner";
import { synthesizeGuidebook } from "../ai/synthesizer";
import { GUIDE_SECTIONS, claimGuideSteps, planGuideSteps } from "./guide";

const CTX = {
  siteUrl: "https://guide.test/wp-admin",
  adminUrl: "https://guide.test/wp-admin/",
  adminMenus: [],
  detectedComponents: ["elementor"],
  postTypes: [],
};

function withGuideScope<T>(fn: () => T): T {
  const prev = process.env.GUIDEBOOK_SECTION_SCOPE;
  process.env.GUIDEBOOK_SECTION_SCOPE = "guide";
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
    else process.env.GUIDEBOOK_SECTION_SCOPE = prev;
  }
}

describe("GUIDE_SECTIONS single source of truth", () => {
  it("lists the 7 section files in reading order", () => {
    expect(GUIDE_SECTIONS.map((e) => e.id)).toEqual([
      "welcome",
      "section-2",
      "section-3",
      "section-3-elementor-1",
      "section-3-elementor-10",
      "section-3-elementor-2",
      "section-3-elementor-11",
    ]);
  });

  it("plans exactly the steps its own takes claim (plan and guide cannot drift)", () => {
    const steps = withGuideScope(() => planGuideSteps(CTX, () => undefined));
    const executed = steps.map((st) => ({
      step: st,
      success: true as const,
      screenshotUrl: `https://img/${st.id}.png`,
      pageTitle: st.title,
      currentUrl: st.urlPath,
      evidence: { buttons: [], headings: [], tableRows: [], tabs: [] as string[] },
    }));
    // Every take key matches at least one planned step.
    const { taken } = claimGuideSteps(executed);
    for (const entry of GUIDE_SECTIONS) {
      for (const take of entry.takes ?? []) {
        expect(
          taken[entry.id][take.key].length,
          `${entry.id}.${take.key} matches no planned step`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it("renders the combined guide end to end with zero missing notes", async () => {
    const plan = withGuideScope(() => generateDeterministicPlan("test", CTX));
    const steps = plan.sections.flatMap((s) => s.steps);
    const executed = steps.map((st) => ({
      step: st,
      success: true as const,
      screenshotUrl: `https://img/${st.id}.png`,
      pageTitle: st.title,
      currentUrl: st.urlPath,
      evidence: { buttons: [], headings: [], tableRows: [], tabs: [] as string[] },
    }));
    const book = await synthesizeGuidebook(plan, executed, CTX);
    expect(book.sections).toHaveLength(7);
    expect(book.markdown).not.toContain("Screenshot missing");
    for (const fig of ["Figure 1 —", "Figure 3.1 —", "Figure 4.1 —", "Figure 5.1 —", "Figure 6.1 —", "Figure 7.1 —"]) {
      expect(book.markdown).toContain(fig);
    }
  });
});
