import { describe, it, expect } from "vitest";
import { generateDeterministicPlan } from "../ai/planner";
import { synthesizeGuidebook } from "../ai/synthesizer";
import { dedupeExecutedSteps } from "../ai/system-understanding";
import {
  FULL_GUIDE_SECTIONS,
  claimGuideSteps,
  guideSections,
  planGuideSteps,
} from "./guide";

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

function withFullGuide<T>(fn: () => T): T {
  const prevFull = process.env.GUIDEBOOK_FULL_GUIDE;
  const prevExtra = process.env.ELEMENTOR_TASKS_EXTRA;
  process.env.GUIDEBOOK_FULL_GUIDE = "1";
  process.env.ELEMENTOR_TASKS_EXTRA = "1";
  try {
    return fn();
  } finally {
    if (prevFull === undefined) delete process.env.GUIDEBOOK_FULL_GUIDE;
    else process.env.GUIDEBOOK_FULL_GUIDE = prevFull;
    if (prevExtra === undefined) delete process.env.ELEMENTOR_TASKS_EXTRA;
    else process.env.ELEMENTOR_TASKS_EXTRA = prevExtra;
  }
}

describe("GUIDE_SECTIONS single source of truth", () => {
  it("lists the called section files in reading order", () => {
    expect(guideSections().map((e) => e.id)).toEqual(["section-5-media"]);
  });

  it("lists all 19 chapters in reading order for the final guide", () => {
    expect(FULL_GUIDE_SECTIONS.map((e) => e.id)).toEqual([
      "welcome",
      "section-2",
      "section-3",
      "section-3-elementor-1",
      "section-3-elementor-10",
      "section-3-elementor-2",
      "section-3-elementor-11",
      "section-3-elementor-3",
      "section-3-elementor-4",
      "section-3-elementor-5",
      "section-3-elementor-6",
      "section-3-elementor-7",
      "section-3-elementor-8",
      "section-3-elementor-9",
      "section-4-blog",
      "section-5-media",
      "section-6-menus",
      "section-7-users",
      "section-8-settings",
    ]);
    expect(FULL_GUIDE_SECTIONS.filter((e) => e.renderGuide)).toHaveLength(19);
  });

  it("plans the complete book and claims every planned figure", () => {
    const steps = planGuideSteps(CTX, () => undefined, FULL_GUIDE_SECTIONS);
    // Chapter 5 plan-filters its tab/global explanation screens, leaving 82
    // photographed steps across the 19 chapters.
    expect(steps).toHaveLength(82);
    expect(new Set(steps.map((step) => step.id)).size).toBe(82);
    expect(steps[0].id).toBe("section-login-portal");
    expect(steps[steps.length - 1].id).toBe("settings-site-health");
    expect(steps[0].figureCaption).toMatch(/^Figure 1\b/);
    expect(steps[steps.length - 1].figureCaption).toMatch(/^Figure 82\b/);

    const executed = steps.map((st) => ({
      step: st,
      success: true as const,
      screenshotUrl: `https://img/${st.id}.png`,
      pageTitle: st.title,
      currentUrl: st.urlPath,
      evidence: { buttons: [], headings: [], tableRows: [], tabs: [] as string[] },
    }));
    const { taken } = claimGuideSteps(executed, FULL_GUIDE_SECTIONS);
    const claimed = Object.values(taken).flatMap((keys) => Object.values(keys).flat());
    expect(claimed).toHaveLength(82);
    expect(new Set(claimed.map((step) => step.step.id)).size).toBe(82);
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
    for (const entry of guideSections()) {
      for (const take of entry.takes ?? []) {
        expect(
          taken[entry.id][take.key].length,
          `${entry.id}.${take.key} matches no planned step`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it("renders all 19 chapters with zero missing figures", async () => {
    const book = await withFullGuide(async () => {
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
      return synthesizeGuidebook(plan, executed, CTX);
    });
    expect(book.sections).toHaveLength(19);
    expect(book.markdown).toContain("## 1. Getting Started, Access & Safety");
    expect(book.markdown).toContain("## 13. Save, Update, and Publish");
    expect(book.markdown).toContain("## 16. Media");
    expect(book.markdown).toContain("## 19. Settings & Site Health");
    expect((book.markdown.match(/!\[Figure /g) ?? [])).toHaveLength(82);
    expect(book.markdown).not.toContain("Screenshot missing");
    expect(book.summary).toContain("Settings & Site Health");
  });

  it("rejects a full guide when any planned figure has no screenshot", async () => {
    await expect(
      withFullGuide(async () => {
        const plan = withGuideScope(() => generateDeterministicPlan("test", CTX));
        const steps = plan.sections.flatMap((s) => s.steps);
        const missingId = "settings-site-health";
        const executed = steps
          .filter((st) => st.id !== missingId)
          .map((st) => ({
            step: st,
            success: true as const,
            screenshotUrl: `https://img/${st.id}.png`,
            pageTitle: st.title,
            currentUrl: st.urlPath,
            evidence: { buttons: [], headings: [], tableRows: [], tabs: [] as string[] },
          }));
        return synthesizeGuidebook(plan, executed, CTX);
      }),
    ).rejects.toMatchObject({
      name: "GuidebookIntegrityError",
      code: "guidebook_missing_figures",
    });
  });

  it("points Chapter 8 at blank canvas space and Chapter 9 at Select", () => {
    const byId = withFullGuide(() => {
      const plan = withGuideScope(() => generateDeterministicPlan("test", CTX));
      return new Map(plan.sections.flatMap((s) => s.steps).map((step) => [step.id, step]));
    });
    const confirm = byId.get("el3-confirm-change");
    const pick = byId.get("el4-pick-image");
    expect(confirm?.labels).toEqual(["Confirm Area"]);
    expect(confirm?.instruction).toContain("blank area of the canv");
    expect(confirm?.instruction).toContain("not live until you click Publish");
    expect(pick?.labels).toEqual(["Select Button"]);
    expect(pick?.instruction).toContain("click Select [Select Button]");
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
