import { describe, expect, it } from "vitest";
import { generateDeterministicPlan } from "../ai/planner";
import { synthesizeGuidebook } from "../ai/synthesizer";
import { detectCapabilities } from "./capabilities";
import { guideSections, planGuideSteps } from "./guide";

const SHOP_CTX = {
  siteUrl: "https://shop.test/wp-admin",
  adminUrl: "https://shop.test/wp-admin/",
  adminMenus: [
    { title: "Products", url: "edit.php?post_type=product" },
    { title: "LiteSpeed Cache", url: "admin.php?page=litespeed-cache" },
  ],
  detectedComponents: ["woocommerce", "litespeed-cache", "elementor"],
  postTypes: ["product", "shop_order", "shop_coupon"],
};

const PLAIN_CTX = {
  siteUrl: "https://plain.test/wp-admin",
  adminUrl: "https://plain.test/wp-admin/",
  adminMenus: [{ title: "Posts", url: "edit.php" }],
  detectedComponents: ["elementor"],
  postTypes: ["post", "page"],
};

function withEnv<T>(fn: () => T): T {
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

describe("capability-gated optional modules", () => {
  it("detects a shop and a cache tool from discovery signals", () => {
    const caps = detectCapabilities(SHOP_CTX);
    expect(caps).toContain("ecommerce");
    expect(caps).toContain("caching");
    expect(detectCapabilities(PLAIN_CTX)).not.toContain("ecommerce");
    expect(detectCapabilities(PLAIN_CTX)).not.toContain("caching");
  });

  it("appends only the modules the site actually has", () => {
    withEnv(() => {
      const shop = guideSections(SHOP_CTX);
      expect(shop).toHaveLength(21);
      expect(shop[19].guideTitle).toBe("20. Products & Orders");
      expect(shop[20].guideTitle).toBe("21. Site Tools & Services");
      expect(shop[19].tocLine).toContain("#20-products-orders");

      const plain = guideSections(PLAIN_CTX);
      expect(plain).toHaveLength(19);
      expect(plain.some((s) => s.optional)).toBe(false);
    });
  });

  it("plans optional steps after the core chapters and marks them optional", () => {
    withEnv(() => {
      const steps = planGuideSteps(SHOP_CTX, () => undefined);
      const optional = steps.filter((s) => s.optionalModule);
      expect(optional.map((s) => s.id)).toEqual([
        "opt-ecom-products",
        "opt-ecom-categories",
        "opt-ecom-orders",
        "opt-tool-cache",
      ]);
      // Optional figures continue the core numbering instead of restarting.
      expect(optional[0].stepNumber).toBe(83);
      expect(steps).toHaveLength(86);
    });
  });

  it("renders an optional chapter and reports it in the contents", async () => {
    const book = await withEnv(async () => {
      const plan = generateDeterministicPlan("test", SHOP_CTX);
      const steps = plan.sections.flatMap((s) => s.steps);
      const executed = steps.map((st) => ({
        step: st,
        success: true as const,
        screenshotUrl: `https://img/${st.id}.png`,
        pageTitle: st.title,
        currentUrl: st.urlPath,
        evidence: { buttons: [], headings: [], tableRows: [], tabs: [] as string[] },
      }));
      return synthesizeGuidebook(plan, executed, SHOP_CTX);
    });
    expect(book.markdown).toContain("## 20. Products & Orders");
    expect(book.markdown).toContain("Figure 20.1 — Products List");
    expect(book.markdown).toContain("## 21. Site Tools & Services");
    expect(book.markdown).toContain("Figure 21.1 — LiteSpeed Cache");
    expect(book.omittedModules).toEqual([]);
  });

  it("drops an optional chapter that could not be captured instead of failing", async () => {
    const book = await withEnv(async () => {
      const plan = generateDeterministicPlan("test", SHOP_CTX);
      const steps = plan.sections.flatMap((s) => s.steps);
      const executed = steps
        .filter((st) => !st.id.startsWith("opt-ecom-"))
        .map((st) => ({
          step: st,
          success: true as const,
          screenshotUrl: `https://img/${st.id}.png`,
          pageTitle: st.title,
          currentUrl: st.urlPath,
          evidence: { buttons: [], headings: [], tableRows: [], tabs: [] as string[] },
        }));
      return synthesizeGuidebook(plan, executed, SHOP_CTX);
    });
    // The chapter is gone, not shown as a gap.
    expect(book.markdown).not.toContain("## 20. Products & Orders");
    expect(book.markdown).toContain("## 21. Site Tools & Services");
    // ...and the operator is told exactly what was lost.
    expect(book.omittedModules).toHaveLength(1);
    expect(book.omittedModules?.[0].id).toBe("optional-ecommerce");
    expect(book.omittedModules?.[0].missing).toHaveLength(3);
  });
});
