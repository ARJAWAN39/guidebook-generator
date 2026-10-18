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
  it("lists the called section files in reading order", () => {
    expect(GUIDE_SECTIONS.map((e) => e.id)).toEqual(["section-4-blog"]);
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

  it("renders the blog chapter end to end with zero missing notes", async () => {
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
    expect(book.sections).toHaveLength(1);
    expect(book.markdown).toContain("## 15. Blog Posts");
    expect(book.markdown).toContain("Figure 15.1 — All Posts");
    expect(book.markdown).toContain("Figure 15.2 — Add Post");
    expect(book.markdown).toContain("Figure 15.3 — Post Settings");
    expect(book.markdown).toContain("Figure 15.4 — Categories");
    expect(book.markdown).toContain("Figure 15.5 — Tags");
    expect(book.markdown).toContain("Figure 15.6 — Featured Image");
    expect(book.markdown).toContain("Figure 15.7 — Scheduling");
    expect(book.markdown).toContain("Figure 15.8 — Post Excerpt");
    expect(book.markdown).toContain("**Before you publish.**");
    expect(book.summary).toContain("Blog Posts");
    expect(book.summary).not.toContain("control room");
    expect(book.markdown).not.toContain("## 13. Save, Update, and Publish");
    expect(book.markdown).not.toContain("Screenshot missing");
    expect(book.markdown).not.toContain("## Appendix");
  });
});
