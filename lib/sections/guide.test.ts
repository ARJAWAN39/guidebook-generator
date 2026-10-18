import { describe, it, expect } from "vitest";
import { generateDeterministicPlan } from "../ai/planner";
import { synthesizeGuidebook } from "../ai/synthesizer";
import { dedupeExecutedSteps } from "../ai/system-understanding";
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
    expect(GUIDE_SECTIONS.map((e) => e.id)).toEqual(["section-5-media"]);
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

  it("renders the media chapter end to end with zero missing notes", async () => {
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
    expect(book.markdown).toContain("## 16. Media");
    expect(book.markdown).toContain("Figure 16.1 — Media Library");
    expect(book.markdown).toContain("Figure 16.2 — Add Media File");
    expect(book.markdown).toContain("Figure 16.3 — Select Files");
    expect(book.markdown).toContain("Figure 16.4 — Grid and List View");
    expect(book.markdown).toContain("Figure 16.5 — Search Media");
    expect(book.markdown).toContain("Figure 16.6 — Attachment Details");
    expect(book.markdown).toContain("Figure 16.7 — Edit Image");
    expect(book.markdown).toContain("**Before you upload.**");
    expect(book.markdown).toContain("**After you upload or change a file.**");
    expect(book.markdown).toContain("**Stay in your lane.**");
    expect(book.summary).toContain("Media");
    expect(book.summary).not.toContain("control room");
    expect(book.markdown).not.toContain("## 13. Save, Update, and Publish");
    expect(book.markdown).not.toContain("Screenshot missing");
    expect(book.markdown).not.toContain("## Appendix");
  });

  it("keeps all seven figures although five upload.php steps dedupe to one representative", async () => {
    const plan = withGuideScope(() => generateDeterministicPlan("test", CTX));
    const steps = plan.sections.flatMap((s) => s.steps);
    // Real scans share one browser page title across the Media Library steps,
    // so the understanding dedupe collapses all five upload.php steps.
    const executed = steps.map((st) => ({
      step: st,
      success: true as const,
      screenshotUrl: `https://img/${st.id}.png`,
      pageTitle: "Media Library ‹ Grease Expert — WordPress",
      currentUrl: st.urlPath,
      evidence: { buttons: [], headings: [], tableRows: [], tabs: [] as string[] },
    }));
    const { steps: representatives } = dedupeExecutedSteps(executed);
    expect(representatives.length).toBe(2);
    // Guide synthesis must receive the full executed set, not the deduped
    // representatives, or the chapter renders missing-figure notes.
    const book = await synthesizeGuidebook(plan, executed, CTX);
    const figures = book.markdown.match(/!\[Figure 16\./g) ?? [];
    expect(figures).toHaveLength(7);
    expect(book.markdown).not.toContain("Screenshot missing");
  });
});
