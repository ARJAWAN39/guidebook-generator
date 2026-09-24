import { callLlm, detectLlmConfig, extractJson } from "./provider";
import type { SiteDiscoveryContext } from "./planner";
import type { ExecutedStep } from "./synthesizer";

export interface WorkflowEvidence {
  key: string;
  title: string;
  purpose: string;
  screenTypes: string[];
  adapters: string[];
  urls: string[];
  screenshotStepNumbers: number[];
  visibleButtons: string[];
  headings: string[];
  tableRows: string[];
  managementAdvice: string[];
  riskLevel: "routine" | "advanced" | "developer_only";
}

export interface InventoryEvidence {
  resourceType: string;
  resourceId?: string;
  title: string;
  editUrl?: string;
  publicUrl?: string;
}

export interface PublicPageSignal {
  url: string;
  title: string;
  headings: string[];
  buttons: string[];
  links: string[];
  commerceSignals: {
    hasAddToCart: boolean;
    hasCartOrCheckout: boolean;
    hasInquiryCta: boolean;
    observedCtas: string[];
  };
}

export interface SystemUnderstandingEvidence {
  inventory?: InventoryEvidence[];
  publicPageSignals?: PublicPageSignal[];
}

export interface SiteSystemUnderstanding {
  siteName: string;
  siteUrl: string;
  businessType: string;
  detectedComponents: string[];
  postTypes: string[];
  commerceMode: "none" | "direct_checkout" | "catalog_inquiry" | "unknown_woocommerce";
  contentModel: Array<{ resourceType: string; count: number; examples: string[]; managementArea: string }>;
  commerceSignals: {
    hasProducts: boolean;
    hasCartCheckoutPages: boolean;
    hasAddToCart: boolean;
    hasInquiryCtas: boolean;
    observedCtas: string[];
    inspectedProductUrls: string[];
  };
  workflowSummary: string;
  workflows: WorkflowEvidence[];
  deduplication: {
    inputScreenshots: number;
    representativeScreenshots: number;
    duplicateGroups: Array<{ keptStepNumber: number; duplicateStepNumbers: number[]; reason: string }>;
  };
  guidebookStrategy: string[];
  cautionAreas: string[];
}

function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function unique(values: Array<string | undefined>): string[] {
  return [...new Set(values.map((value) => cleanText(value || "")).filter(Boolean))];
}

function normalizeResourceType(value: string): string {
  return cleanText(value).toLowerCase().replace(/[^a-z0-9_-]+/g, "_") || "content";
}

function pathOf(input?: string): string {
  if (!input) return "";
  try {
    const url = new URL(input);
    return `${url.pathname}${url.search}`;
  } catch {
    return input;
  }
}

function workflowKeyForResourceType(resourceType: string): string | undefined {
  const type = normalizeResourceType(resourceType);
  if (type === "product") return "woocommerce.product.list";
  if (type === "page") return "pages.list";
  if (type === "attachment") return "media.library";
  if (type === "motorcycle" || type === "motorcycles") return "cpt.motorcycles.list";
  if (type === "accessory" || type === "accessories") return "cpt.accessory.list";
  if (type === "htslider_slider") return "cpt.slider";
  if (type === "aigpl_gallery") return "cpt.gallery";
  if (type && !["content", "post"].includes(type)) return `cpt.${type}.list`;
  return undefined;
}

function workflowKeyFor(step: ExecutedStep): string {
  const urlPath = pathOf(step.currentUrl || step.step.urlPath).toLowerCase();
  const title = `${step.step.title} ${step.pageTitle || ""}`.toLowerCase();

  if (urlPath.includes("post_type=product")) return urlPath.includes("post-new.php") ? "woocommerce.product.editor" : "woocommerce.product.list";
  if (urlPath.includes("page=wc-orders") || urlPath.includes("post_type=shop_order")) return "woocommerce.orders";
  if (urlPath.includes("post_type=shop_coupon")) return "woocommerce.coupons";
  if (urlPath.includes("post_type=motorcycles")) return urlPath.includes("post-new.php") ? "cpt.motorcycles.editor" : "cpt.motorcycles.list";
  if (urlPath.includes("post_type=accessory")) return urlPath.includes("post-new.php") ? "cpt.accessory.editor" : "cpt.accessory.list";
  if (urlPath.includes("post_type=htslider_slider")) return "cpt.slider";
  if (urlPath.includes("post_type=aigpl_gallery")) return "cpt.gallery";
  if (urlPath.includes("post_type=elementor_library")) return "elementor.templates";
  if (urlPath.includes("action=elementor") || title.includes("elementor")) return `elementor.${cleanText(step.step.title).toLowerCase().replace(/[^a-z0-9]+/g, ".")}`;
  if (urlPath.includes("edit.php?post_type=page")) return "pages.list";
  if (urlPath.includes("post-new.php?post_type=page")) return "pages.editor";
  if (urlPath.includes("upload.php")) return "media.library";
  if (urlPath.includes("nav-menus.php")) return "appearance.menus";
  if (urlPath.includes("users.php")) return "users";
  if (urlPath.includes("plugins.php") || urlPath.includes("plugin-install.php")) return "plugins";
  if (urlPath.includes("themes.php") || urlPath.includes("customize.php")) return "appearance";
  if (urlPath.includes("options-")) return "settings";
  if (title.includes("dashboard")) return "dashboard";
  return `screen.${cleanText(title).toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "") || "unknown"}`;
}

function workflowTitle(key: string): string {
  const titles: Record<string, string> = {
    "woocommerce.product.list": "WooCommerce Product Catalog",
    "woocommerce.product.editor": "WooCommerce Product Editor",
    "woocommerce.orders": "WooCommerce Orders",
    "woocommerce.coupons": "WooCommerce Coupons",
    "cpt.motorcycles.editor": "Motorcycle Model Editor",
    "cpt.motorcycles.list": "Motorcycle Model List",
    "cpt.accessory.editor": "Accessory Listing Editor",
    "cpt.accessory.list": "Accessory Listing List",
    "cpt.slider": "Slider Management",
    "cpt.gallery": "Gallery Management",
    "elementor.templates": "Elementor Templates",
    "pages.list": "Pages List",
    "pages.editor": "Page Editor",
    "media.library": "Media Library",
    "appearance.menus": "Navigation Menus",
    users: "User Management",
    plugins: "Plugin Management",
    appearance: "Appearance and Theme Controls",
    settings: "WordPress Settings",
    dashboard: "Dashboard Overview",
  };
  return titles[key] || key.split(".").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}

function workflowPurpose(key: string, commerceMode: SiteSystemUnderstanding["commerceMode"]): string {
  if (key === "woocommerce.product.editor" || key === "woocommerce.product.list") {
    return commerceMode === "catalog_inquiry"
      ? "Manage catalog products that visitors review before contacting the business, rather than completing checkout directly."
      : "Manage WooCommerce products, pricing, categories, images, and product visibility.";
  }
  if (key.startsWith("cpt.motorcycles")) return "Manage motorcycle model records and model-specific website content.";
  if (key.startsWith("cpt.accessory")) return "Manage accessory listings shown on the website.";
  if (key === "pages.list" || key === "pages.editor") return "Manage public website pages, many of which may use Elementor layouts.";
  if (key === "media.library") return "Upload, organize, and reuse images and files across the website.";
  if (key === "appearance.menus") return "Control the website header/footer navigation structure.";
  if (key === "cpt.slider") return "Manage promotional sliders or homepage banner content.";
  if (key === "cpt.gallery") return "Manage album/gallery content shown on public pages.";
  if (key === "plugins") return "Review installed plugins; routine users should not install, deactivate, or update plugins without developer approval.";
  if (key === "settings") return "Review global WordPress configuration; changes here can affect the whole site.";
  return "Manage or review this WordPress admin area.";
}

function riskFor(key: string): WorkflowEvidence["riskLevel"] {
  if (["plugins", "settings", "appearance", "elementor.templates", "users"].includes(key)) return "developer_only";
  if (key.includes("orders") || key.includes("coupons") || key.includes("menus")) return "advanced";
  return "routine";
}

function adviceFor(key: string, commerceMode: SiteSystemUnderstanding["commerceMode"]): string[] {
  if (key.startsWith("woocommerce.product")) {
    const base = [
      "Use WooCommerce as the source of truth for product names, descriptions, images, categories, and product visibility.",
      "Preview the public product page after updates.",
    ];
    if (commerceMode === "catalog_inquiry") {
      base.unshift("Explain this as a catalog/inquiry workflow: visitors contact the business instead of buying through an Add to Cart checkout.");
    }
    return base;
  }
  if (key.startsWith("cpt.accessory")) return ["Explain this in client language as accessory listing management, not as a technical custom post type.", "Tell users to update title, description, category, and featured image before publishing."];
  if (key.startsWith("cpt.motorcycles")) return ["Explain this as motorcycle model management.", "Call out custom fields/specifications if visible in the editor."];
  if (key === "pages.editor" || key === "pages.list") return ["Separate Elementor editing from standard WordPress block editing.", "Warn users to preview responsive/mobile layout after changing visual pages."];
  if (key === "media.library") return ["Require descriptive filenames and alt text.", "Recommend compressed images before upload."];
  if (riskFor(key) === "developer_only") return ["Mark this as advanced or developer-only in the guidebook.", "Do not tell non-technical users to change this area unless instructed by the website developer."];
  return ["Explain the workflow using plain, non-technical language.", "Include what the screen is for and when the client should use it."];
}

function buildContentModel(evidence?: SystemUnderstandingEvidence): SiteSystemUnderstanding["contentModel"] {
  const grouped = new Map<string, InventoryEvidence[]>();
  for (const item of evidence?.inventory || []) {
    const type = normalizeResourceType(item.resourceType);
    grouped.set(type, [...(grouped.get(type) || []), item]);
  }

  return [...grouped.entries()]
    .map(([resourceType, items]) => ({
      resourceType,
      count: items.length,
      examples: unique(items.map((item) => item.title)).slice(0, 8),
      managementArea: workflowTitle(workflowKeyForResourceType(resourceType) || `cpt.${resourceType}.list`),
    }))
    .sort((a, b) => b.count - a.count || a.resourceType.localeCompare(b.resourceType));
}

function inferCommerceSignals(
  context: SiteDiscoveryContext,
  steps: ExecutedStep[],
  evidence?: SystemUnderstandingEvidence,
): SiteSystemUnderstanding["commerceSignals"] {
  const inventory = evidence?.inventory || [];
  const publicSignals = evidence?.publicPageSignals || [];
  const observedCtas = unique([
    ...steps.flatMap((step) => step.evidence?.buttons || []),
    ...steps.flatMap((step) => step.evidence?.tableRows || []),
    ...publicSignals.flatMap((signal) => signal.commerceSignals.observedCtas),
    ...publicSignals.flatMap((signal) => signal.buttons),
    ...publicSignals.flatMap((signal) => signal.links),
  ]).slice(0, 30);

  const combined = observedCtas.join(" ").toLowerCase();
  const hasProducts =
    context.postTypes.includes("product") ||
    context.detectedComponents.some((item) => /woocommerce/i.test(item)) ||
    inventory.some((item) => normalizeResourceType(item.resourceType) === "product");

  return {
    hasProducts,
    hasCartCheckoutPages: inventory.some((item) => /^(cart|checkout|basket)$/i.test(item.title)),
    hasAddToCart:
      publicSignals.some((signal) => signal.commerceSignals.hasAddToCart) ||
      /\b(add to cart|buy now|place order)\b/i.test(combined),
    hasInquiryCtas:
      publicSignals.some((signal) => signal.commerceSignals.hasInquiryCta) ||
      /\b(contact us|contact|enquir|inquir|whatsapp|call now|request quote|book test ride)\b/i.test(combined),
    observedCtas,
    inspectedProductUrls: unique(publicSignals.map((signal) => signal.url)).slice(0, 8),
  };
}

function inferCommerceMode(
  context: SiteDiscoveryContext,
  steps: ExecutedStep[],
  evidence?: SystemUnderstandingEvidence,
): SiteSystemUnderstanding["commerceMode"] {
  const signals = inferCommerceSignals(context, steps, evidence);
  const hasWoo = signals.hasProducts || context.detectedComponents.some((item) => /woocommerce/i.test(item));
  if (!hasWoo) return "none";

  const textEvidence = steps.flatMap((step) => [
    step.step.title,
    step.step.instruction,
    step.pageTitle,
    step.currentUrl,
    ...(step.evidence?.buttons || []),
    ...(step.evidence?.headings || []),
    ...(step.evidence?.tableRows || []),
  ]).join(" ").toLowerCase();

  const hasInquiry = signals.hasInquiryCtas || /\b(contact us|contact|enquir|inquir|whatsapp|call now|request quote|book test ride)\b/i.test(textEvidence);
  const hasCart = signals.hasAddToCart || /\b(add to cart|buy now|place order)\b/i.test(textEvidence);

  if (hasCart) return "direct_checkout";
  if (hasInquiry) return "catalog_inquiry";
  return "unknown_woocommerce";
}

function inferBusinessType(context: SiteDiscoveryContext): string {
  const combined = `${context.siteTitle || ""} ${context.siteUrl} ${context.postTypes.join(" ")} ${context.adminMenus.map((m) => m.title).join(" ")}`.toLowerCase();
  if (/bike|motor|motorcycle|honda|accessor/.test(combined)) return "Motorcycle dealer website with catalog and inquiry workflows";
  if (/shop|product|woocommerce/.test(combined)) return "Product catalog or commerce website";
  return "WordPress business website";
}

export function dedupeExecutedSteps(executedSteps: ExecutedStep[]): {
  steps: ExecutedStep[];
  duplicateGroups: SiteSystemUnderstanding["deduplication"]["duplicateGroups"];
} {
  const kept = new Map<string, ExecutedStep>();
  const duplicateGroups = new Map<string, { keptStepNumber: number; duplicateStepNumbers: number[]; reason: string }>();

  const evidenceScore = (step: ExecutedStep): number => {
    const title = `${step.step.title} ${step.pageTitle || ""}`.toLowerCase();
    const weakPenalty = /\b(loading|blank|error|not found|forbidden|unauthorized|untitled)\b/.test(title) ? -10 : 0;
    return (
      (step.success ? 20 : 0) +
      (step.screenshotUrl ? 12 : 0) +
      (step.focusScreenshotUrl ? 4 : 0) +
      (step.evidence?.buttons.length || 0) +
      (step.evidence?.headings.length || 0) +
      (step.evidence?.tableRows.length || 0) +
      weakPenalty
    );
  };

  for (const step of executedSteps) {
    const isElementor = (step.currentUrl || step.step.urlPath || "").includes("action=elementor") || /elementor/i.test(step.step.title);
    // The key must distinguish different plan steps that intentionally share
    // one screen: e.g. the Visit Site hover, the Dashboard overview, and the
    // Cache Purge hover all capture index.php with the same page title, but
    // each feeds a different guidebook figure with different annotations.
    // Section + action + target keep those apart while true duplicates
    // (same section, same interaction, same screen) still merge.
    const key = isElementor
      ? `elementor|${step.step.id}|${cleanText(step.step.title).toLowerCase()}`
      : [
          cleanText(step.step.sectionTitle).toLowerCase(),
          step.step.action || "",
          step.step.targetSelector || "",
          workflowKeyFor(step),
          pathOf(step.currentUrl || step.step.urlPath).replace(/([?&](post|product|item|paged)=)[^&]+/g, "$1*"),
          cleanText(step.pageTitle || step.step.title).toLowerCase(),
        ].join("|");

    const existing = kept.get(key);
    if (!existing) {
      kept.set(key, step);
      continue;
    }

    const shouldReplace = evidenceScore(step) > evidenceScore(existing);
    const keptStep = shouldReplace ? step : existing;
    const duplicateStep = shouldReplace ? existing : step;
    if (shouldReplace) {
      kept.set(key, step);
    }

    const group = duplicateGroups.get(key) || {
      keptStepNumber: keptStep.step.stepNumber,
      duplicateStepNumbers: [],
      reason: "Same workflow URL/title/screen context; kept the clearest successful screenshot and merged the duplicate.",
    };
    group.keptStepNumber = keptStep.step.stepNumber;
    group.duplicateStepNumbers.push(duplicateStep.step.stepNumber);
    group.duplicateStepNumbers = [...new Set(group.duplicateStepNumbers.filter((stepNumber) => stepNumber !== group.keptStepNumber))].sort((a, b) => a - b);
    duplicateGroups.set(key, group);
  }

  return { steps: [...kept.values()], duplicateGroups: [...duplicateGroups.values()] };
}

export function buildHeuristicSystemUnderstanding(
  context: SiteDiscoveryContext,
  executedSteps: ExecutedStep[],
  evidence?: SystemUnderstandingEvidence,
): SiteSystemUnderstanding {
  const deduped = dedupeExecutedSteps(executedSteps);
  const commerceMode = inferCommerceMode(context, deduped.steps, evidence);
  const commerceSignals = inferCommerceSignals(context, deduped.steps, evidence);
  const contentModel = buildContentModel(evidence);
  const workflowGroups = new Map<string, ExecutedStep[]>();

  for (const step of deduped.steps) {
    const key = workflowKeyFor(step);
    workflowGroups.set(key, [...(workflowGroups.get(key) || []), step]);
  }

  const workflows: WorkflowEvidence[] = [...workflowGroups.entries()].map(([key, steps]) => ({
    key,
    title: workflowTitle(key),
    purpose: workflowPurpose(key, commerceMode),
    screenTypes: unique(steps.map((step) => step.evidence?.screenType)),
    adapters: unique(steps.map((step) => step.evidence?.adapter)),
    urls: unique(steps.map((step) => step.currentUrl || step.step.urlPath)),
    screenshotStepNumbers: steps.map((step) => step.step.stepNumber),
    visibleButtons: unique(steps.flatMap((step) => step.evidence?.buttons || [])).slice(0, 20),
    headings: unique(steps.flatMap((step) => step.evidence?.headings || [])).slice(0, 20),
    tableRows: unique(steps.flatMap((step) => step.evidence?.tableRows || [])).slice(0, 12),
    managementAdvice: adviceFor(key, commerceMode),
    riskLevel: riskFor(key),
  }));

  for (const model of contentModel) {
    const key = workflowKeyForResourceType(model.resourceType);
    if (!key || workflows.some((workflow) => workflow.key === key)) continue;
    workflows.push({
      key,
      title: workflowTitle(key),
      purpose: workflowPurpose(key, commerceMode),
      screenTypes: ["inventory"],
      adapters: model.resourceType === "product" ? ["woocommerce"] : ["wordpress-core"],
      urls: unique((evidence?.inventory || []).filter((item) => normalizeResourceType(item.resourceType) === model.resourceType).map((item) => item.editUrl)).slice(0, 8),
      screenshotStepNumbers: [],
      visibleButtons: [],
      headings: model.examples,
      tableRows: model.examples,
      managementAdvice: adviceFor(key, commerceMode),
      riskLevel: riskFor(key),
    });
  }

  const cautionAreas = workflows
    .filter((workflow) => workflow.riskLevel !== "routine")
    .map((workflow) => workflow.title);

  return {
    siteName: context.siteTitle || "WordPress Site",
    siteUrl: context.siteUrl,
    businessType: inferBusinessType(context),
    detectedComponents: context.detectedComponents,
    postTypes: context.postTypes,
    commerceMode,
    contentModel,
    commerceSignals,
    workflowSummary: workflows.length
      ? `Detected ${workflows.length} management workflow${workflows.length === 1 ? "" : "s"} across ${context.detectedComponents.join(", ") || "WordPress"}. ${commerceMode === "catalog_inquiry" ? "WooCommerce appears to operate as a catalog/inquiry flow." : ""}`.trim()
      : "No representative workflow screenshots were captured yet.",
    workflows,
    deduplication: {
      inputScreenshots: executedSteps.length,
      representativeScreenshots: deduped.steps.length,
      duplicateGroups: deduped.duplicateGroups,
    },
    guidebookStrategy: [
      "Write from workflow groups, not individual screenshots.",
      "Use screenshots as evidence for each workflow and avoid repeating near-identical images.",
      "Translate WordPress technical labels into business language.",
      commerceMode === "catalog_inquiry"
        ? "Describe WooCommerce as catalog/inquiry management, not direct online checkout."
        : "Only describe checkout/order workflows when Add to Cart, Cart, Checkout, or Orders evidence exists.",
      "Mark settings, plugins, users, themes, and templates as advanced areas.",
    ],
    cautionAreas,
  };
}

export async function generateSystemUnderstanding(
  context: SiteDiscoveryContext,
  executedSteps: ExecutedStep[],
  evidence?: SystemUnderstandingEvidence,
): Promise<{ understanding: SiteSystemUnderstanding; representativeSteps: ExecutedStep[] }> {
  const heuristic = buildHeuristicSystemUnderstanding(context, executedSteps, evidence);
  const representativeSteps = dedupeExecutedSteps(executedSteps).steps;

  if (!detectLlmConfig()) {
    return { understanding: heuristic, representativeSteps };
  }

  try {
    const response = await callLlm(
      [
        {
          role: "system",
          content: `You classify WordPress evidence into a site-specific management model.
Do not assume WooCommerce means direct selling. If product evidence shows Contact Us, WhatsApp, enquiry, or no Add to Cart evidence, classify it as catalog/inquiry.
Return only JSON matching the supplied structure. Keep every workflow grounded in observed URLs, buttons, titles, components, and post types.`,
        },
        {
          role: "user",
          content: `Improve this heuristic understanding without inventing unsupported workflows:
${JSON.stringify(heuristic, null, 2)}`,
        },
      ],
      { jsonMode: true, temperature: 0.1, maxTokens: 4096 },
    );
    const refined = extractJson<SiteSystemUnderstanding>(response);
    return { understanding: { ...heuristic, ...refined }, representativeSteps };
  } catch (error) {
    console.warn("LLM system understanding failed, using heuristic understanding:", error);
    return { understanding: heuristic, representativeSteps };
  }
}
