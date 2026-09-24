import { describe, it, expect } from "vitest";
import { generateHeuristicPlan, type SiteDiscoveryContext } from "./planner";
import { synthesizeWithTemplate } from "./synthesizer";
import { buildHeuristicSystemUnderstanding, dedupeExecutedSteps } from "./system-understanding";
import { makeVisualEvidenceKey, reviewEvidenceScreenshot } from "./visual-review";

describe("AI Action Planner & Synthesizer", () => {
  const mockContext: SiteDiscoveryContext = {
    siteUrl: "https://fastbikes.com.my",
    frontendUrl: "https://fastbikes.com.my/",
    adminUrl: "https://fastbikes.com.my/wp-admin/",
    siteTitle: "Fast Bikes",
    adminMenus: [
      { title: "Products", url: "edit.php?post_type=product" },
      { title: "Motorcycle", url: "edit.php?post_type=motorcycle" },
      { title: "Pages", url: "edit.php?post_type=page" },
      { title: "Media", url: "upload.php" },
    ],
    detectedComponents: ["WooCommerce", "Advanced Custom Fields", "Elementor"],
    postTypes: ["product", "motorcycle", "page", "post"],
  };

  it("generates a structured browser action plan based on prompt and detected components", () => {
    const plan = generateHeuristicPlan("Create a guide for managing variable products and motorcycle specs", mockContext);

    expect(plan.guideTitle).toContain("Fast Bikes");
    expect(plan.sections.length).toBeGreaterThanOrEqual(3);

    const allSteps = plan.sections.flatMap((s) => s.steps);
    expect(allSteps.length).toBeGreaterThanOrEqual(5);

    const productStep = allSteps.find((s) => s.urlPath.includes("post_type=product"));
    expect(productStep).toBeDefined();
    expect(productStep?.highlightSelectors.length).toBeGreaterThan(0);

    const mediaSteps = allSteps.filter((s) => /media|upload/i.test(`${s.sectionTitle} ${s.title}`));
    expect(mediaSteps.map((s) => s.urlPath)).toContain("upload.php");
    expect(mediaSteps.map((s) => s.urlPath)).toContain("media-new.php");
  });

  it("synthesizes a formatted guidebook markdown matching Shinjiru handbook standard", () => {
    const plan = generateHeuristicPlan("Fast Bikes guide", mockContext);
    const mockExecuted = plan.sections.flatMap((sec) =>
      sec.steps.map((st, i) => ({
        step: st,
        screenshotUrl: `https://storage.example.com/scans/123/step-${i}.png`,
        success: true,
      }))
    );

    const guidebook = synthesizeWithTemplate(plan, mockExecuted, mockContext);

    expect(guidebook.title.toUpperCase()).toContain("FASTBIKES.COM.MY");
    expect(guidebook.markdown).toContain("# WEBSITE HANDBOOK");
    expect(guidebook.markdown).toContain("CONFIDENTIAL");
    expect(guidebook.markdown).toContain("Table of Contents");
    expect(guidebook.markdown).toContain("Shinjiru Technology Sdn. Bhd.");
    expect(guidebook.markdown).toContain("Media Asset Management");
    expect(guidebook.markdown).toContain("DO NOT TOUCH");
    expect(guidebook.stepsCount).toBe(mockExecuted.length);
  });

  it("prefers curated plan highlights for flagged steps instead of AI guesses", async () => {
    const { pickHighlightCandidates } = await import("./browser-agent");
    const planStep = {
      highlightSelectors: ["#adminmenu", "#wpadminbar"],
      labels: ["Navigation Sidebar", "Top Admin Toolbar"],
      preferPlanHighlights: true,
    };
    const aiControls = [{ selector: "#save-post", label: "Save Draft" }];

    // Flagged step ignores AI controls entirely (no Save Draft badge).
    expect(pickHighlightCandidates(planStep, { isElementorStep: false, aiControls }))
      .toEqual({ selectors: ["#adminmenu", "#wpadminbar"], labels: ["Navigation Sidebar", "Top Admin Toolbar"] });
    // Elementor steps keep existing behavior.
    expect(pickHighlightCandidates({ highlightSelectors: ["#a"], labels: ["A"] }, { isElementorStep: true, aiControls }).selectors)
      .toEqual(["#a"]);
    // Unflagged steps still prefer AI controls when present, plan otherwise.
    expect(pickHighlightCandidates({ highlightSelectors: ["#a"], labels: ["A"] }, { isElementorStep: false, aiControls }).selectors)
      .toEqual(["#save-post"]);
    expect(pickHighlightCandidates({ highlightSelectors: ["#a"], labels: ["A"] }, { isElementorStep: false, aiControls: [] }).selectors)
      .toEqual(["#a"]);
  });

  it("flags the dashboard step to use curated highlights", () => {
    const plan = generateHeuristicPlan("Fast Bikes guide", mockContext);
    const dashboard = plan.sections.flatMap((s) => s.steps).find((st) => st.title === "Main WordPress Dashboard Overview");
    expect(dashboard).toBeDefined();
    expect(dashboard!.preferPlanHighlights).toBe(true);
    expect(dashboard!.labels).toEqual(["Navigation Sidebar", "Top Admin Toolbar"]);
  });

  it("decides the next browser agent action for plugin and product prompts", async () => {
    const { decideNextAgentAction } = await import("./browser-agent");
    const mockPageState = {
      url: "https://fastbikes.com.my/wp-admin/",
      title: "Dashboard",
      menuItems: [
        { text: "Plugins", href: "https://fastbikes.com.my/wp-admin/plugins.php" },
        { text: "Products", href: "https://fastbikes.com.my/wp-admin/edit.php?post_type=product" },
      ],
      subMenus: [],
      buttons: [{ text: "Add New Plugin", selector: ".page-title-action" }],
      tabs: [],
      headings: ["Dashboard"],
      tableRows: [],
    };

    const action = await decideNextAgentAction(
      "Log in and go to plugins page and take a screenshot",
      mockPageState,
      [],
      "https://fastbikes.com.my/wp-admin/"
    );

    expect(["navigate", "screenshot"]).toContain(action.action);
    if (action.action === "navigate") {
      expect(action.url).toContain("plugins.php");
    }

    const onPluginPage = {
      ...mockPageState,
      url: "https://fastbikes.com.my/wp-admin/plugins.php",
    };
    const step2Action = await decideNextAgentAction(
      "Log in and go to plugins page and take a screenshot",
      onPluginPage,
      [{ action: "screenshot", description: "Installed Plugins", url: onPluginPage.url }],
      "https://fastbikes.com.my/wp-admin/"
    );

    expect(step2Action.action).toBe("navigate");
    if (step2Action.action === "navigate") {
      expect(step2Action.url).toContain("plugin-install.php");
    }
  });

  it("classifies WooCommerce inquiry/catalog evidence without assuming direct checkout", () => {
    const plan = generateHeuristicPlan("Fast Bikes product guide", mockContext);
    const productStep = plan.sections.flatMap((section) => section.steps).find((step) => step.urlPath.includes("post_type=product"));
    expect(productStep).toBeDefined();

    const understanding = buildHeuristicSystemUnderstanding(mockContext, [
      {
        step: productStep!,
        success: true,
        currentUrl: "https://fastbikes.com.my/wp-admin/post-new.php?post_type=product",
        pageTitle: "Add new product ‹ Fast Bikes — WordPress",
        evidence: {
          buttons: ["Contact Us", "WhatsApp"],
          headings: ["Product data", "Product image"],
          tableRows: [],
          tabs: ["General", "Inventory", "Attributes"],
          screenType: "content_editor",
          adapter: "woocommerce",
        },
      },
    ]);

    expect(understanding.commerceMode).toBe("catalog_inquiry");
    expect(understanding.guidebookStrategy.join(" ")).toContain("catalog/inquiry");
  });

  it("uses inventory and public CTA evidence to understand WooCommerce catalog inquiry sites", () => {
    const understanding = buildHeuristicSystemUnderstanding(mockContext, [], {
      inventory: [
        {
          resourceType: "product",
          resourceId: "10",
          title: "Honda ADV 160",
          editUrl: "https://fastbikes.com.my/wp-admin/post.php?post=10&action=edit",
          publicUrl: "https://fastbikes.com.my/product/honda-adv-160/",
        },
        {
          resourceType: "page",
          resourceId: "20",
          title: "Contact Us",
          editUrl: "https://fastbikes.com.my/wp-admin/post.php?post=20&action=edit",
          publicUrl: "https://fastbikes.com.my/contact-us/",
        },
      ],
      publicPageSignals: [
        {
          url: "https://fastbikes.com.my/product/honda-adv-160/",
          title: "Honda ADV 160 - Fast Bikes",
          headings: ["Honda ADV 160"],
          buttons: ["Contact Us", "WhatsApp"],
          links: ["Contact Us", "WhatsApp"],
          commerceSignals: {
            hasAddToCart: false,
            hasCartOrCheckout: false,
            hasInquiryCta: true,
            observedCtas: ["Contact Us", "WhatsApp"],
          },
        },
      ],
    });

    expect(understanding.commerceMode).toBe("catalog_inquiry");
    expect(understanding.contentModel.find((model) => model.resourceType === "product")?.examples).toContain("Honda ADV 160");
    expect(understanding.commerceSignals.observedCtas).toContain("Contact Us");
    expect(understanding.workflows.some((workflow) => workflow.key === "woocommerce.product.list")).toBe(true);
  });

  it("deduplicates repeated screenshots from the same workflow context", () => {
    const plan = generateHeuristicPlan("Accessory workflow", mockContext);
    const baseStep = plan.sections.flatMap((section) => section.steps)[0];
    const duplicateSteps = [
      {
        step: { ...baseStep, stepNumber: 1, title: "Configure Accessory Details" },
        success: true,
        currentUrl: "https://fastbikes.com.my/wp-admin/post-new.php?post_type=accessory",
        pageTitle: "Add New Accessory ‹ Fast Bikes — WordPress",
      },
      {
        step: { ...baseStep, stepNumber: 2, title: "Quick Publish Configuration" },
        success: true,
        currentUrl: "https://fastbikes.com.my/wp-admin/post-new.php?post_type=accessory",
        pageTitle: "Add New Accessory ‹ Fast Bikes — WordPress",
      },
    ];

    const result = dedupeExecutedSteps(duplicateSteps);

    expect(result.steps).toHaveLength(1);
    expect(result.duplicateGroups[0]?.duplicateStepNumbers).toEqual([2]);
  });

  it("keeps Visit Site, Dashboard, and Cache steps sharing one index.php screen", () => {
    // Real-world trap: all three capture index.php with the identical page
    // title, but each feeds a different guidebook figure with different
    // annotations — dropping any of them produces a text-only section.
    const mkStep = (overrides: object) => ({
      step: {
        id: "step-x",
        stepNumber: 1,
        sectionTitle: "Section",
        title: "Title",
        instruction: "Do it.",
        urlPath: "index.php",
        action: "navigate" as const,
        highlightSelectors: [],
        figureCaption: "Figure",
        ...overrides,
      },
      success: true,
      currentUrl: "https://example.test/wp-admin/index.php",
      pageTitle: "Dashboard ‹ Example — WordPress",
      screenshotUrl: "https://storage.example.test/s.png",
    });
    const steps = [
      mkStep({
        id: "step-1", stepNumber: 1, sectionTitle: "1. Website Overview",
        title: "WordPress Admin Bar — Site Name & Visit Site Shortcut",
        action: "hover" as const, targetSelector: "#wp-admin-bar-site-name",
      }),
      mkStep({
        id: "step-11", stepNumber: 11, sectionTitle: "3. WordPress Dashboard & Navigation",
        title: "Main WordPress Dashboard Overview",
      }),
      mkStep({
        id: "step-21", stepNumber: 21, sectionTitle: "12. Publishing Workflow & Cache Purge",
        title: "Cache Purge & Live Verification Controls",
        action: "hover" as const,
        targetSelector: "#wp-admin-bar-litespeed-menu, #wp-admin-bar-wp-rocket",
      }),
    ];

    const result = dedupeExecutedSteps(steps);

    expect(result.steps).toHaveLength(3);
    expect(result.duplicateGroups).toHaveLength(0);
  });

  it("rejects repeated visual evidence for the same WordPress workflow", async () => {
    const plan = generateHeuristicPlan("Media workflow", mockContext);
    const mediaStep = plan.sections.flatMap((section) => section.steps).find((step) => step.urlPath === "upload.php");
    expect(mediaStep).toBeDefined();

    const analysis = {
      title: "Media Library",
      url: "https://fastbikes.com.my/wp-admin/upload.php",
      canonicalUrl: "https://fastbikes.com.my/wp-admin/upload.php",
      screenType: "media_library",
      adapter: "wordpress-core",
      signature: "media-library-signature",
      targets: [{ id: "target-1", role: "a", label: "Add New", locator: ".page-title-action", classification: "safe_navigation" as const, box: { x: 1, y: 1, width: 100, height: 30 } }],
      components: ["WordPress Core"],
      unsupportedAreas: [],
      metadata: {},
    };
    const pageState = {
      url: analysis.url,
      title: "Media Library",
      menuItems: [],
      subMenus: [],
      buttons: [{ text: "Add New", selector: ".page-title-action" }],
      tabs: [],
      headings: ["Media Library"],
      tableRows: ["logo.png"],
    };
    const seenVisualKeys = new Set<string>([makeVisualEvidenceKey({ planStep: mediaStep!, analysis })]);

    const review = await reviewEvidenceScreenshot({
      planStep: mediaStep!,
      analysis,
      pageState,
      screenshot: Buffer.alloc(80_000, 1),
      seenVisualKeys,
    });

    expect(review.accepted).toBe(false);
    expect(review.blockerReasons.join(" ")).toContain("already");
  });

  it("detects Gemini provider when GEMINI_API_KEY or LLM_PROVIDER=gemini is configured", async () => {
    const { detectLlmConfig } = await import("./provider");
    const oldKey = process.env.GEMINI_API_KEY;
    const oldProvider = process.env.LLM_PROVIDER;

    process.env.LLM_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "AQ.test_gemini_key";
    process.env.GEMINI_MODEL = "gemini-3.6-flash";

    const config = detectLlmConfig();
    expect(config?.provider).toBe("gemini");
    expect(config?.model).toBe("gemini-3.6-flash");
    expect(config?.baseUrl).toBe("https://generativelanguage.googleapis.com/v1beta");

    process.env.GEMINI_API_KEY = oldKey;
    process.env.LLM_PROVIDER = oldProvider;
  });

  it("detects Ollama provider when OLLAMA_MODEL or LLM_PROVIDER is configured", async () => {
    const { detectLlmConfig } = await import("./provider");
    const oldProvider = process.env.LLM_PROVIDER;
    const oldModel = process.env.OLLAMA_MODEL;

    process.env.LLM_PROVIDER = "ollama";
    process.env.OLLAMA_MODEL = "kimi-k3:cloud";

    const config = detectLlmConfig();
    expect(config?.provider).toBe("ollama");
    expect(config?.model).toBe("kimi-k3:cloud");
    expect(config?.baseUrl).toBe("http://127.0.0.1:11434/v1");

    process.env.LLM_PROVIDER = oldProvider;
    process.env.OLLAMA_MODEL = oldModel;
  });

  it("detects Groq provider when GROQ_API_KEY is configured", async () => {
    const { detectLlmConfig } = await import("./provider");
    const oldKey = process.env.GROQ_API_KEY;
    const oldModel = process.env.GROQ_MODEL;
    const oldProvider = process.env.LLM_PROVIDER;

    process.env.LLM_PROVIDER = "groq";
    process.env.GROQ_API_KEY = "gsk_test123";
    process.env.GROQ_MODEL = "openai/gpt-oss-120b";

    const config = detectLlmConfig();
    expect(config?.provider).toBe("groq");
    expect(config?.model).toBe("openai/gpt-oss-120b");
    expect(config?.baseUrl).toBe("https://api.groq.com/openai/v1");

    process.env.GROQ_API_KEY = oldKey;
    process.env.GROQ_MODEL = oldModel;
    process.env.LLM_PROVIDER = oldProvider;
  });

  it("produces distinct visual keys for sequential Elementor workflow steps on the same page", async () => {
    const { makeVisualEvidenceKey } = await import("./visual-review");
    const baseAnalysis = {
      title: "Elementor Editor",
      url: "https://example.test/wp-admin/post.php?post=133&action=elementor",
      canonicalUrl: "https://example.test/wp-admin/post.php?post=133&action=elementor",
      screenType: "admin_page" as const,
      adapter: "wordpress-core",
      signature: "elementor-base-sig",
      targets: [],
      components: ["Elementor"],
      unsupportedAreas: [],
      metadata: {},
    };

    const step3 = {
      id: "step-3",
      stepNumber: 3,
      sectionTitle: "1. Website Overview & Visual Page Builder (Elementor)",
      title: "Elementor Full Visual Workspace Anatomy",
      instruction: "Select widgets from the left panel.",
      urlPath: "post.php?post=133&action=elementor",
      action: "navigate" as const,
      highlightSelectors: ["#elementor-panel"],
      labels: ["Elementor Panel"],
      figureCaption: "Figure 3",
    };

    const step4 = {
      id: "step-4",
      stepNumber: 4,
      sectionTitle: "1. Website Overview & Visual Page Builder (Elementor)",
      title: "Elementor Widget Library & Elements Search",
      instruction: "Search for Heading or Container widgets.",
      urlPath: "post.php?post=133&action=elementor",
      action: "hover" as const,
      targetSelector: "#elementor-panel-elements-search-input",
      highlightSelectors: ["#elementor-panel-elements-search-input"],
      labels: ["Search Elements"],
      figureCaption: "Figure 4",
    };

    const key3 = makeVisualEvidenceKey({ planStep: step3, analysis: baseAnalysis });
    const key4 = makeVisualEvidenceKey({ planStep: step4, analysis: baseAnalysis });

    expect(key3).not.toBe(key4);
    expect(key3.length).toBeGreaterThan(0);
    expect(key4.length).toBeGreaterThan(0);
  });
});


