import { describe, expect, it } from "vitest";
import { generateDeterministicPlan } from "../ai/planner";
import { synthesizeGuidebook } from "../ai/synthesizer";
import { detectCapabilities } from "./capabilities";
import { FULL_GUIDE_SECTIONS, guideSections, planGuideSteps } from "./guide";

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
  const prevOpt = process.env.GUIDEBOOK_ENABLE_OPTIONAL;
  process.env.GUIDEBOOK_FULL_GUIDE = "1";
  process.env.ELEMENTOR_TASKS_EXTRA = "1";
  process.env.GUIDEBOOK_SECTION_SCOPE = "guide";
  process.env.GUIDEBOOK_ENABLE_OPTIONAL = "1";
  try {
    return fn();
  } finally {
    if (prevFull === undefined) delete process.env.GUIDEBOOK_FULL_GUIDE;
    else process.env.GUIDEBOOK_FULL_GUIDE = prevFull;
    if (prevExtra === undefined) delete process.env.ELEMENTOR_TASKS_EXTRA;
    else process.env.ELEMENTOR_TASKS_EXTRA = prevExtra;
    if (prevScope === undefined) delete process.env.GUIDEBOOK_SECTION_SCOPE;
    else process.env.GUIDEBOOK_SECTION_SCOPE = prevScope;
    if (prevOpt === undefined) delete process.env.GUIDEBOOK_ENABLE_OPTIONAL;
    else process.env.GUIDEBOOK_ENABLE_OPTIONAL = prevOpt;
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
      const coreCount = FULL_GUIDE_SECTIONS.length;
      const shop = guideSections(SHOP_CTX);
      expect(shop).toHaveLength(coreCount + 2);
      expect(shop[coreCount].guideTitle).toBe(`${coreCount + 1}. Products & Orders`);
      expect(shop[coreCount + 1].guideTitle).toBe(`${coreCount + 2}. Site Tools & Services`);
      expect(shop[coreCount].tocLine).toContain(`#${coreCount + 1}-products-orders`);

      const plain = guideSections(PLAIN_CTX);
      expect(plain).toHaveLength(coreCount);
      expect(plain.some((s) => s.optional)).toBe(false);
    });
  });

  it("plans optional steps after the core chapters and marks them optional", () => {
    withEnv(() => {
      const coreSteps = planGuideSteps(PLAIN_CTX, () => undefined);
      const steps = planGuideSteps(SHOP_CTX, () => undefined);
      const optional = steps.filter((s) => s.optionalModule);
      expect(optional.map((s) => s.id)).toEqual([
        "opt-ecom-products",
        "opt-ecom-add-product",
        "opt-ecom-product-price",
        "opt-ecom-product-image",
        "opt-ecom-categories",
        "opt-ecom-orders",
        "opt-ecom-coupons",
        "opt-tool-cache",
      ]);
      // Optional figures continue the core numbering instead of restarting.
      expect(optional[0].stepNumber).toBe(coreSteps.length + 1);
      expect(steps).toHaveLength(coreSteps.length + 8);
    });
  });

  it("renders an optional chapter and reports it in the contents", async () => {
    const coreCount = FULL_GUIDE_SECTIONS.length;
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
    expect(book.markdown).toContain(`## ${coreCount + 1}. Products & Orders`);
    expect(book.markdown).toContain(`Figure ${coreCount + 1}.1 — All Products & Add New Product`);
    expect(book.markdown).toContain(`Figure ${coreCount + 1}.3 — Set Price & Stock (Product Data)`);
    expect(book.markdown).toContain(`## ${coreCount + 2}. Site Tools & Services`);
    expect(book.markdown).toContain(`Figure ${coreCount + 2}.1 — LiteSpeed Cache`);
    expect(book.omittedModules).toEqual([]);
  });

  it("drops an optional chapter that could not be captured instead of failing", async () => {
    const coreCount = FULL_GUIDE_SECTIONS.length;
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
    expect(book.markdown).not.toContain(`## ${coreCount + 1}. Products & Orders`);
    expect(book.markdown).toContain(`## ${coreCount + 2}. Site Tools & Services`);
    // ...and the operator is told exactly what was lost.
    expect(book.omittedModules).toHaveLength(1);
    expect(book.omittedModules?.[0].id).toBe("optional-ecommerce");
    expect(book.omittedModules?.[0].missing).toHaveLength(7);
  });

  it("detects Elementor Form Submissions and MetForm Entries for Form Enquiries", () => {
    const FORMS_CTX = {
      siteUrl: "https://biz.test/wp-admin",
      adminUrl: "https://biz.test/wp-admin/",
      adminMenus: [
        {
          title: "Elementor",
          url: "admin.php?page=elementor",
          subItems: [{ title: "Submissions", url: "admin.php?page=e-form-submissions" }],
        },
        {
          title: "MetForm",
          url: "edit.php?post_type=metform-form",
          subItems: [{ title: "Entries", url: "edit.php?post_type=metform-entry" }],
        },
      ],
      detectedComponents: ["elementor"],
      postTypes: ["post", "page", "metform-entry"],
    };

    expect(detectCapabilities(FORMS_CTX)).toContain("forms");
    withEnv(() => {
      const sections = guideSections(FORMS_CTX, undefined, { profile: "informative" });
      expect(sections.map((s) => s.id)).toContain("optional-forms");
      const steps = planGuideSteps(FORMS_CTX, () => undefined, sections);
      const formSteps = steps.filter((s) => s.id.startsWith("opt-form-"));
      expect(formSteps.map((s) => s.id)).toEqual([
        "opt-form-elementor-submissions",
        "opt-form-metform-entries",
      ]);
      expect(formSteps[0].preferPlanHighlights).toBe(true);
    });
  });

  it("adds ACF Custom Product Fields and direct HPOS Orders URL when detected on an E-Commerce site", () => {
    const ACF_SHOP_CTX = {
      siteUrl: "https://med.test/wp-admin",
      adminUrl: "https://med.test/wp-admin/",
      adminMenus: [
        {
          title: "WooCommerce",
          url: "admin.php?page=wc-admin",
          subItems: [{ title: "Orders", url: "admin.php?page=wc-orders" }],
        },
        { title: "Products", url: "edit.php?post_type=product" },
        { title: "ACF", url: "edit.php?post_type=acf-field-group" },
      ],
      detectedComponents: ["woocommerce", "elementor"],
      postTypes: ["product", "shop_coupon", "acf-field-group"],
    };

    withEnv(() => {
      const sections = guideSections(ACF_SHOP_CTX, undefined, { profile: "ecommerce" });
      const steps = planGuideSteps(ACF_SHOP_CTX, () => undefined, sections);
      const ecomSteps = steps.filter((s) => s.id.startsWith("opt-ecom-"));
      expect(ecomSteps.map((s) => s.id)).toEqual([
        "opt-ecom-products",
        "opt-ecom-add-product",
        "opt-ecom-product-acf",
        "opt-ecom-product-price",
        "opt-ecom-product-image",
        "opt-ecom-categories",
        "opt-ecom-orders",
        "opt-ecom-coupons",
      ]);
      const ordersStep = ecomSteps.find((s) => s.id === "opt-ecom-orders");
      expect(ordersStep?.urlPath).toBe("admin.php?page=wc-orders");
    });
  });
});
