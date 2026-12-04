import { callLlm, detectLlmConfig, extractJson } from "./provider";
import {
  buildArrivalStep,
  buildTopBarElementorStep,
  buildVisitSiteStep,
} from "../sections/frontend-entry";
import { buildDashboardStep, pinDashboardHighlights, section2 } from "../sections/section-2";
import { section1 } from "../sections/section-1";
import { section3 } from "../sections/section-3-entry";
import { elementorTasksExtra } from "../sections/types";
import { buildEl1Steps } from "../sections/section-3-elementor-1";
import { buildEl2Steps } from "../sections/section-3-elementor-2";
import { buildEl3Steps } from "../sections/section-3-elementor-3";
import { buildEl4Steps } from "../sections/section-3-elementor-4";
import { buildEl5Steps } from "../sections/section-3-elementor-5";
import { buildEl6Steps } from "../sections/section-3-elementor-6";
import { buildEl7Steps } from "../sections/section-3-elementor-7";
import { buildEl8Steps } from "../sections/section-3-elementor-8";
import { buildEl9Steps } from "../sections/section-3-elementor-9";
import { buildEl10Steps } from "../sections/section-3-elementor-10";
import { buildEl11Steps } from "../sections/section-3-elementor-11";
import { guideSections, planGuideSteps } from "../sections/guide";
import { detectCapabilities, type CapabilityId } from "../sections/capabilities";
import type { GuideAddon, GuideProfile, GuideSelection } from "../scans/types";
export { pinDashboardHighlights };

export interface PlanStep {
  id: string;
  stepNumber: number;
  sectionTitle: string;
  title: string;
  instruction: string;
  urlPath: string; // Relative to wp-admin/ or absolute path
  action: "navigate" | "click" | "hover" | "expand_tab" | "screenshot";
  targetSelector?: string;
  highlightSelectors: string[];
  labels?: string[]; // E.g. ["Add New", "Search & Filter", "Records Table"]
  figureCaption: string;
  calloutNote?: string;
  /**
   * When true, the runner uses this step's own highlightSelectors/labels
   * instead of AI-guessed controls — for screens where the curated targets
   * (e.g. dashboard sidebar + toolbar) matter more than whatever the AI
   * happens to notice.
   */
  preferPlanHighlights?: boolean;
  /**
   * Run the section owner's prepare hook before screen analysis. Needed when
   * the plan URL is a list screen but the screenshot lives in an editor that
   * the prepare hook opens, so analysis/pageState describe the same pixels.
   */
  prepareBeforeAnalysis?: boolean;
  /**
   * Set on steps that belong to an optional, capability-gated module. The
   * full-guide completeness check ignores these steps: an optional module
   * that cannot be captured is dropped from the book instead of failing the
   * whole guide.
   */
  optionalModule?: string;
}

export interface AutomationPlan {
  prompt: string;
  guideTitle: string;
  summary: string;
  targetAudience: string;
  /**
   * Capabilities detected on the site at planning time. Stored with the plan
   * so a regenerated book keeps the same optional chapters as the scan that
   * produced it.
   */
  capabilities?: CapabilityId[];
  /** Selected guidebook preset and optional chapters so regeneration matches the original scan. */
  guideProfile?: GuideProfile;
  guideAddons?: GuideAddon[];
  sections: Array<{
    title: string;
    description: string;
    steps: PlanStep[];
  }>;
}

export interface ElementorProfile {
  layoutEngine: "containers" | "sections" | "unknown";
  editorUi: "v2-topbar" | "classic-bottombar" | "unknown";
  hasStickyHeader: boolean;
}

export interface SiteDiscoveryContext {
  siteUrl: string;
  adminUrl: string;
  siteTitle?: string;
  adminMenus: Array<{ title: string; url: string; subItems?: Array<{ title: string; url: string }> }>;
  detectedComponents: string[];
  postTypes: string[];
  taxonomies?: string[];
  elementorUrl?: string;
  elementorProfile?: ElementorProfile;
}

export type GuidebookSectionScope = "welcome" | "section2" | "section3" | "elementor1" | "elementor-widgets" | "elementor-responsive" | "elementor-tasks" | "entry" | "guide" | "all";

/**
 * Section-by-section build mode:
 * - welcome: Section 1 only (no capture).
 * - section2: Sections 1 + 2 (login + dashboard capture only).
 * - section3: Sections 1–3.2 + editor overview.
 * - elementor1: Section 4 Editor Overview only (overview steps).
 * - elementor-widgets: Widget Panel steps only (panel tabs, Globals, search, grid).
 * - elementor-responsive: Responsive switcher step only (devices).
 * - elementor-tasks: editing tasks only (el2–el9, navigator through history).
 * - entry: section-3-entry.ts only (visit-site, live button, pages row).
 * - all: full guidebook.
 */
export function guidebookSectionScope(): GuidebookSectionScope {
  const v = process.env.GUIDEBOOK_SECTION_SCOPE;
  if (v === "section2") return "section2";
  if (v === "section3") return "section3";
  if (v === "elementor1") return "elementor1";
  if (v === "elementor-widgets") return "elementor-widgets";
  if (v === "elementor-responsive") return "elementor-responsive";
  if (v === "elementor-tasks") return "elementor-tasks";
  if (v === "entry") return "entry";
  if (v === "guide") return "guide";
  return v === "welcome" ? "welcome" : "all";
}

export async function generateAutomationPlan(
  prompt: string,
  context: SiteDiscoveryContext,
  selection?: GuideSelection,
): Promise<AutomationPlan> {
  const scope = guidebookSectionScope();
  if (scope === "welcome") {
    return {
      prompt,
      guideTitle: `${context.siteTitle || "WordPress"} Website User Guide`,
      summary: "Section 1 only: welcome, safety rules, and glossary.",
      targetAudience: "Client content managers",
      sections: [],
    };
  }
  const llm = detectLlmConfig();

  if (scope === "all" && llm) {
    try {
      return await generatePlanWithLlm(prompt, context);
    } catch (error) {
      console.warn("LLM plan generation failed, using deterministic planner fallback:", error);
    }
  }

  return generateDeterministicPlan(prompt, context, selection);
}

async function generatePlanWithLlm(
  prompt: string,
  context: SiteDiscoveryContext
): Promise<AutomationPlan> {
  const compStr = (context.detectedComponents || []).join(" ").toLowerCase();
  const isElementor = compStr.includes("elementor") || /elementor|visual builder|builder/i.test(prompt);
  const elementorPath = context.elementorUrl || "post.php?post=133&action=elementor";

  const systemPrompt = `You are an expert WordPress Technical Writer and Playwright Automation Architect.
Your task is to analyze a website designer's request and the discovered WordPress structure to produce a structured, safe, step-by-step browser automation plan.

The browser automation will:
1. Navigate through the WordPress admin and public frontend.
2. Expand relevant tabs/panels (e.g. WooCommerce Product Data tabs, ACF meta boxes, Gutenberg/Elementor blocks).
3. Apply visual red highlight boxes around key UI controls.
4. Capture screenshots for every step.

SAFETY RULES:
- ONLY safe, non-destructive navigation and tab opening.
- NEVER delete, publish, change settings, or submit live form data.
- Use realistic admin paths relative to wp-admin (e.g. "edit.php?post_type=product", "post-new.php?post_type=product", "upload.php", "edit.php?post_type=page").
- FRONTEND REQUIREMENT: You MUST include these two steps exactly as specified (they teach clients how to reach the visual builder from the live site and back every Section 6 of the handbook):
  * Title "WordPress Admin Bar — Site Name & Visit Site Shortcut", instruction mentioning hovering the site title [Site Name] in the top black admin toolbar and clicking [Visit Site Shortcut], urlPath "index.php", action "hover", targetSelector "#wp-admin-bar-site-name", highlightSelectors ["#wp-admin-bar-site-name", "#wp-admin-bar-view-site"], labels ["Site Name", "Visit Site Shortcut"].
  * Title "Live Public Website — Edit with Elementor Action Shortcut", instruction mentioning clicking the Edit with Elementor link [Edit with Elementor] in the top black toolbar while viewing the live public website, urlPath "${context.siteUrl}", action "hover", targetSelector "[id^=\"wp-admin-bar-elementor_edit\"]", highlightSelectors ["[id^=\"wp-admin-bar-elementor_edit\"]", "#wp-admin-bar-elementor_edit", "#wpadminbar"], labels ["Edit with Elementor", "Header & Footer Shortcuts"]. The frontend menu item id varies per page (elementor_edit_page, elementor_edit_doc_<id>), so the prefix selector is required.
${isElementor ? `- ELEMENTOR REQUIREMENT: When Elementor is present or requested, you MUST include visual editor steps using urlPath "${elementorPath}" with titles covering:
  * "Elementor Full Visual Workspace Anatomy" (highlight: ["#elementor-panel, .elementor-panel", "#elementor-preview-responsive-wrapper, #elementor-preview-iframe"], labels: ["Widget Library & Tool Panel", "Live Visual Canvas"])
  * "Elementor Widget Library & Elements Search" (highlight: ["#elementor-panel-elements-search-input", ".elementor-panel-category-basic, .elementor-element-wrapper:nth-of-type(1)"], labels: ["Search Widgets", "Basic Widgets Grid"])
  * "Elementor Page Settings & Document Controls" (highlight: ["button[aria-label*='Page Settings' i], #elementor-panel-footer-settings", "#elementor-panel, #elementor-controls"], labels: ["Page Settings Icon", "Page Settings Panel"])
  * "Elementor Structure & Section Navigator" (highlight: ["button[aria-label*='Structure' i], [class*='navigator-toggle']", "#elementor-navigator, aside#elementor-navigator"], labels: ["Structure Toggle Button", "Structure Hierarchy Window"])
  * "Elementor Responsive Mode & Safe Publishing Controls" (highlight: ["header button[aria-label*='Mobile' i], header [class*='device'], [class*='responsive']", "header button:has-text('Publish'), button.MuiButton-containedPrimary, #elementor-panel-saver-button-publish"], labels: ["Device Switcher (Mobile/Tablet)", "Publish / Save Changes Button"])` : ""}

Return ONLY valid JSON matching this structure. Section titles MUST follow this new TOC:
- "1. Welcome, Purpose & The DO NOT TOUCH Red List"
- "2. System Access & WordPress Control Room"
- "3. Elementor Visual Builder: Entry Methods" (MAIN FOCUS)
- "4. Anatomy of the Elementor Workspace" (MAIN FOCUS)
- "5. Practical Editing: Text, Headings & Buttons" (MAIN FOCUS)
- "6. Practical Editing: Images, Banners & Media"
- "7. Structure & Navigator: Organizing Sections"
- "8. Responsive Design: Mobile & Tablet Verification"
- "9. Safe Recovery & Publishing"
- "10. Managing Pages & Document Settings"
- "11. Media Library & Upload Best Practices"
- "12. Customer Inquiries & Dynamic Content"
- "13. Site Navigation & Menus"
- "14. Publishing Verification & Cache Purge"
- "15. Emergency Troubleshooting & Agency Contacts"
{
  "guideTitle": "Website Operations Handbook",
  "summary": "Comprehensive step-by-step content management guide with Elementor as the primary focus.",
  "targetAudience": "Non-technical client website manager",
  "sections": [
    {
      "title": "2. System Access & WordPress Control Room",
      "description": "How to log in and find the main content areas.",
      "steps": [
        {
          "id": "step-1",
          "stepNumber": 1,
          "sectionTitle": "2. System Access & WordPress Control Room",
          "title": "Log in and view main navigation",
          "instruction": "Open the left menu [Navigation Sidebar] to access content sections or use the top bar [Admin Toolbar].",
          "urlPath": "index.php",
          "action": "navigate",
          "highlightSelectors": ["#adminmenu", "#wpadminbar"],
          "labels": ["Navigation Sidebar", "Admin Toolbar"],
          "figureCaption": "Figure 1 — Main WordPress navigation sidebar",
          "calloutNote": "Ignore promotional notices unless instructed by developer."
        }
      ]
    }
  ]
}
}`;

  const userContent = `DESIGNER PROMPT / REQUEST:
"${prompt}"

DISCOVERED WORDPRESS SITE CONTEXT:
- Site URL: ${context.siteUrl}
- Admin URL: ${context.adminUrl}
- Site Title: ${context.siteTitle || "WordPress Site"}
- Detected Plugins & Adapters: ${JSON.stringify(context.detectedComponents)}
- Custom Post Types: ${JSON.stringify(context.postTypes)}
- Available Admin Menus: ${JSON.stringify(context.adminMenus.slice(0, 40))}

Create an actionable, comprehensive 15 to 60 step browser automation plan that captures exact screens for the designer's requested comprehensive guide covering all management areas (Frontend Overview, Login, Dashboard, Media Library & Uploads, Pages, Page Builder/Elementor, all Custom Post Types list & add views, Custom Fields/ACF, Brand/Categories Taxonomies, Menus, Forms Inquiries, SEO, and Cache Purge). Model the click-through path exactly as a visitor-turned-editor experiences it: login → dashboard → hover/click Visit Site → live frontend arrival → hover/click Edit with Elementor → visual editor, then every management area in turn. One screenshot per screen: never plan a workflow step without a corresponding screenshot, and do not cap coverage — 50+ steps are welcome when the site has many management areas.`;

  const responseText = await callLlm(
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ],
    { jsonMode: true, temperature: 0.2 }
  );

  const parsed = extractJson<AutomationPlan>(responseText);
  parsed.prompt = prompt;
  return sanitizePlan(parsed, context);
}

function sanitizePlan(plan: AutomationPlan, context: SiteDiscoveryContext): AutomationPlan {
  let stepIndex = 1;
  const sections = (plan.sections || []).map((sec, secIdx) => {
    const steps = (sec.steps || []).map((st) => {
      let cleanUrl = st.urlPath || "index.php";
      if (!cleanUrl.startsWith("http")) {
        cleanUrl = cleanUrl.replace(/^https?:\/\/[^/]+\/wp-admin\/?/, "");
        cleanUrl = cleanUrl.replace(/^\/wp-admin\/?/, "");
        cleanUrl = cleanUrl.replace(/^\/+/, "");
      }

      let highlightSelectors = Array.isArray(st.highlightSelectors) ? st.highlightSelectors : [".page-title-action"];
      let labels = Array.isArray(st.labels) ? st.labels : undefined;

      const titleLower = (st.title || "").toLowerCase();
      const urlLower = (cleanUrl || "").toLowerCase();
      const isElementor = urlLower.includes("action=elementor") || titleLower.includes("elementor");

      if (isElementor) {
        if (/workspace|anatomy/i.test(titleLower)) {
          highlightSelectors = ["#elementor-panel, .elementor-panel", "#elementor-preview-responsive-wrapper, #elementor-preview-iframe"];
          labels = ["Widget Library & Tool Panel", "Live Visual Canvas"];
        } else if (/widget.*search|library.*search|elements search/i.test(titleLower)) {
          highlightSelectors = ["#elementor-panel-elements-search-input", ".elementor-element-wrapper:nth-of-type(1), .elementor-panel-category-basic, #elementor-panel-elements-wrapper"];
          labels = ["Search Widgets", "Basic Widgets Grid"];
        } else if (/page settings|document settings|inspector|content.*style/i.test(titleLower)) {
          highlightSelectors = ["button[aria-label*='Page Settings' i], button[aria-label*='Settings' i], #elementor-panel-footer-settings", "#elementor-panel, #elementor-controls"];
          labels = ["Page Settings Icon", "Page Settings Panel"];
        } else if (/structure|navigator/i.test(titleLower)) {
          highlightSelectors = ["button[aria-label*='Structure' i], [class*='navigator-toggle']", "#elementor-navigator, aside#elementor-navigator"];
          labels = ["Structure Toggle Button", "Structure Hierarchy Window"];
        } else if (/responsive|publish/i.test(titleLower)) {
          highlightSelectors = ["header button[aria-label*='Mobile' i], header [class*='device'], [class*='responsive']", "header button:has-text('Publish'), button.MuiButton-containedPrimary, #elementor-panel-saver-button-publish"];
          labels = ["Device Switcher (Mobile/Tablet)", "Publish / Save Changes Button"];
        }
      }

      return {
        id: st.id || `step-${stepIndex}`,
        stepNumber: stepIndex++,
        sectionTitle: sec.title || `Section ${secIdx + 1}`,
        title: st.title || `Step ${stepIndex}`,
        instruction: st.instruction || "Navigate to this section and update required fields.",
        urlPath: cleanUrl,
        action: st.action || "navigate",
        targetSelector: st.targetSelector,
        highlightSelectors,
        labels,
        figureCaption: st.figureCaption || `Figure ${stepIndex - 1} — ${st.title}`,
        calloutNote: st.calloutNote,
        preferPlanHighlights: st.preferPlanHighlights,
      };
    });

    // Pin the dashboard overview to its curated targets no matter what the
    // LLM named or highlighted: sidebar + top bar only, never AI guesses
    // like Save Draft. Skips the Visit-Site and cache hover steps that share
    // index.php but target specific admin-bar menus.
    const pinnedSteps = pinDashboardHighlights(steps);

    return {
      title: sec.title || `Section ${secIdx + 1}`,
      description: sec.description || "",
      steps: pinnedSteps,
    };
  });

  return {
    prompt: plan.prompt || "",
    guideTitle: plan.guideTitle || `${context.siteTitle || "WordPress"} Website User Guide`,
    summary: plan.summary || "Step-by-step user guide for website content management.",
    targetAudience: plan.targetAudience || "Client content managers",
    sections: ensureFrontendSteps(sections, context),
  };
}

/**
 * Pins any dashboard-overview step (whatever the LLM named it) to the
 * curated sidebar + top-bar targets. Owned by the dashboard section module;
 * re-exported above for backwards compatibility (tests, resynthesize API).
 */

/**
 * Guarantees the two frontend hover steps exist even when the LLM omits or
 * renames them. Without these, Section 6.1/6.2 of the handbook renders as
 * text-only with no screenshot. Exported so the resynthesize API can upgrade
 * plans stored by older code.
 */
export function ensureFrontendSteps(
  sections: AutomationPlan["sections"],
  context: SiteDiscoveryContext,
): AutomationPlan["sections"] {
  const allSteps = sections.flatMap((sec) => sec.steps);
  const hasVisitSite = allSteps.some(
    (st) =>
      st.targetSelector === "#wp-admin-bar-site-name" ||
      /visit site|view-site|wp-admin-bar-site-name|wp-admin-bar-view-site/i.test(
        `${st.title} ${st.figureCaption} ${(st.labels || []).join(" ")} ${(st.highlightSelectors || []).join(" ")}`,
      ),
  );
  const hasTopBarElementor = allSteps.some(
    (st) =>
      (st.targetSelector || "").includes("wp-admin-bar-elementor") ||
      /wp-admin-bar-elementor|elementor_edit|top admin bar.*elementor|elementor.*top admin bar|live public website.*elementor|edit with elementor action shortcut/i.test(
        `${st.title} ${st.sectionTitle}`,
      ),
  );
  if (hasVisitSite && hasTopBarElementor) return sections;

  const missing: PlanStep[] = [];
  if (!hasVisitSite) {
    missing.push({
      id: "step-frontend-visit-site",
      stepNumber: 0,
      sectionTitle: "1. Website Overview & Public Architecture",
      title: "WordPress Admin Bar — Site Name & Visit Site Shortcut",
      instruction:
        "In the WordPress admin dashboard, hover over your site title [Site Name] in the top black admin toolbar and click [Visit Site Shortcut] to switch directly to the live public website.",
      urlPath: "index.php",
      action: "hover",
      targetSelector: "#wp-admin-bar-site-name",
      highlightSelectors: ["#wp-admin-bar-site-name", "#wp-admin-bar-view-site"],
      labels: ["Site Name", "Visit Site Shortcut"],
      figureCaption: "Figure — WordPress Admin Bar — Site Name & Visit Site Shortcut",
      calloutNote: "Hover over the site title in the top admin bar to open the quick shortcut to your live public website.",
    });
  }
  if (!hasTopBarElementor) {
    missing.push({
      id: "step-frontend-elementor-shortcut",
      stepNumber: 0,
      sectionTitle: "1. Website Overview & Public Architecture",
      title: "Live Public Website — Edit with Elementor Action Shortcut",
      instruction:
        "While viewing any page on your live public website, click the Edit with Elementor link [Edit with Elementor] in the top black toolbar to directly enter the visual builder.",
      urlPath: context.siteUrl,
      action: "hover",
      targetSelector: "[id^=\"wp-admin-bar-elementor_edit\"]",
      highlightSelectors: ["[id^=\"wp-admin-bar-elementor_edit\"]", "#wp-admin-bar-elementor_edit", "#wpadminbar"],
      labels: ["Edit with Elementor", "Header & Footer Shortcuts"],
      figureCaption: "Figure — Live Public Website — Edit with Elementor Action Shortcut",
      calloutNote: "Clicking Edit with Elementor from the live site immediately opens the page in the visual drag-and-drop editor.",
    });
  }

  const patched = sections.length > 0 ? [...sections] : [{
    title: "1. Website Overview & Public Architecture",
    description: "Overview of the public frontend website layout, top navigation, and visual live page builder.",
    steps: [],
  }];
  patched[0] = { ...patched[0], steps: [...missing, ...patched[0].steps] };
  let stepIndex = 1;
  return patched.map((sec) => ({
    ...sec,
    steps: sec.steps.map((st) => ({ ...st, stepNumber: stepIndex++ })),
  }));
}

export function generateDeterministicPlan(
  prompt: string,
  context: SiteDiscoveryContext,
  selection?: GuideSelection,
): AutomationPlan {
  if (guidebookSectionScope() === "welcome") {
    return {
      prompt,
      guideTitle: `${context.siteTitle || "WordPress"} Website User Guide`,
      summary: "Section 1 only: welcome, safety rules, and glossary.",
      targetAudience: "Client content managers",
      sections: [],
    };
  }
  const compStr = (context.detectedComponents || []).join(" ").toLowerCase();
  const ptList = (context.postTypes || []).map((pt) => pt.toLowerCase());
  const menuStr = (context.adminMenus || []).map((m) => `${m.title} ${m.url}`).join(" ").toLowerCase();

  const isWoo = compStr.includes("woocommerce") || ptList.includes("product") || menuStr.includes("product") || /product|shop|cart|store/i.test(prompt);
  const isElementor = compStr.includes("elementor") || menuStr.includes("elementor") || /elementor|visual builder|builder/i.test(prompt);

  const ignoredPt = new Set([
    "post", "page", "attachment", "wp_block", "wp_template", "wp_template_part", "wp_navigation",
    "nav_menu_item", "custom_css", "customize_changeset", "oembed_cache", "user_request",
    "wp_global_styles", "elementor_library", "elementor_snippet", "product", "shop_order",
    "shop_coupon", "shop_webhook",
  ]);

  const customPosts = context.postTypes.filter((pt) => !ignoredPt.has(pt.toLowerCase()));

  const formPluginMenu = context.adminMenus.find((m) =>
    /metform|wpforms|flamingo|contact|fluent|gravity|ninja/i.test(m.title) ||
    /metform|wpforms|flamingo|contact|fluent|gravity|ninja/i.test(m.url)
  );

  const seoMenu = context.adminMenus.find((m) =>
    /yoast|wpseo|rank-math|aioseo|seo/i.test(m.title) || /wpseo|rank-math|aioseo/i.test(m.url)
  );

  const sections: AutomationPlan["sections"] = [];
  let stepIndex = 1;

  const elementorPath = context.elementorUrl || "post.php?post=133&action=elementor";

  // 1. Frontend & Elementor Visual Builder (owned by the frontend-entry section module)
  const entrySectionTitle = isElementor
    ? "3. Elementor Visual Builder"
    : "2. System Access & WordPress Control Room";
  const section1Steps: PlanStep[] = [
    buildVisitSiteStep(stepIndex++, entrySectionTitle),
    buildArrivalStep(stepIndex++, entrySectionTitle, context.siteUrl),
    buildTopBarElementorStep(stepIndex++, entrySectionTitle, context.siteUrl),
  ];

  if (isElementor) {
    section1Steps.push(
      {
        id: `step-${stepIndex}`,
        stepNumber: stepIndex++,
        sectionTitle: "3. Elementor Visual Builder",
        title: "Elementor Full Visual Workspace Anatomy",
        instruction: "Select widgets from the left panel, click directly on elements in the visual canvas to edit copy/media, check container structure, and click Update to save changes.",
        urlPath: elementorPath,
        action: "navigate",
        highlightSelectors: [
          "#elementor-panel, .elementor-panel",
          "#elementor-preview-responsive-wrapper, #elementor-preview-iframe",
        ],
        labels: ["Widget Library & Tool Panel", "Live Visual Canvas"],
        figureCaption: `Figure ${stepIndex - 1} — Elementor Full Visual Workspace & Live Canvas`,
        calloutNote: "Edit text and images directly in the visual preview without touching HTML code.",
      },
      {
        id: `step-${stepIndex}`,
        stepNumber: stepIndex++,
        sectionTitle: "3. Elementor Visual Builder",
        title: "Elementor Widget Library & Elements Search",
        instruction: "Search over 50+ modular drag-and-drop elements including Headings, Text Blocks, Images, Buttons, Icons, and Forms.",
        urlPath: elementorPath,
        action: "navigate",
        highlightSelectors: [
          "#elementor-panel-elements-search-input",
          ".elementor-element-wrapper:nth-of-type(1), .elementor-panel-category-basic, #elementor-panel-elements-wrapper",
        ],
        labels: ["Search Widgets", "Basic Widgets Grid"],
        figureCaption: `Figure ${stepIndex - 1} — Elementor Widget Library & Search Controls`,
        calloutNote: "Drag any widget into the canvas to instantly add new content blocks.",
      },
      {
        id: `step-${stepIndex}`,
        stepNumber: stepIndex++,
        sectionTitle: "3. Elementor Visual Builder",
        title: "Elementor Page Settings & Document Controls",
        instruction: "Click the Page Settings gear icon [Page Settings Icon] in the top toolbar to configure page status, document title, featured image, and layout options [Page Settings Panel].",
        urlPath: elementorPath,
        action: "navigate",
        highlightSelectors: [
          "button[aria-label*='Page Settings' i], button[aria-label*='Settings' i], #elementor-panel-footer-settings",
          "#elementor-panel, #elementor-controls",
        ],
        labels: ["Page Settings Icon", "Page Settings Panel"],
        figureCaption: `Figure ${stepIndex - 1} — Elementor Page Settings and Document Options`,
        calloutNote: "Always verify document status (Draft vs Published) before navigating away.",
      },
      {
        id: `step-${stepIndex}`,
        stepNumber: stepIndex++,
        sectionTitle: "3. Elementor Visual Builder",
        title: "Elementor Structure & Section Navigator",
        instruction: "Click the Structure icon [Structure Toggle Button] in the top toolbar to open the page outline tree [Structure Hierarchy Window] for selecting and reordering sections.",
        urlPath: elementorPath,
        action: "navigate",
        highlightSelectors: [
          "button[aria-label*='Structure' i], [class*='navigator-toggle']",
          "#elementor-navigator, aside#elementor-navigator",
        ],
        labels: ["Structure Toggle Button", "Structure Hierarchy Window"],
        figureCaption: `Figure ${stepIndex - 1} — Elementor Structure & Section Hierarchy Navigator`,
        calloutNote: "Use the navigator to select and reorder nested sections that are hard to click on canvas.",
      },
      {
        id: `step-${stepIndex}`,
        stepNumber: stepIndex++,
        sectionTitle: "3. Elementor Visual Builder",
        title: "Elementor Responsive Mode & Safe Publishing Controls",
        instruction: "Switch between Desktop, Tablet, and Mobile 375px views to verify mobile layouts before saving live.",
        urlPath: elementorPath,
        action: "navigate",
        highlightSelectors: [
          "header button[aria-label*='Mobile' i], header [class*='device'], [class*='responsive']",
          "header button:has-text('Publish'), button.MuiButton-containedPrimary, #elementor-panel-saver-button-publish",
        ],
        labels: ["Device Switcher (Mobile/Tablet)", "Publish / Save Changes Button"],
        figureCaption: `Figure ${stepIndex - 1} — Elementor Responsive Breakpoint Switcher & Mobile Verification`,
        calloutNote: "Always check Mobile Mode before hitting the green Update button.",
      },
      {
        id: `step-${stepIndex}`,
        stepNumber: stepIndex++,
        sectionTitle: "3. Elementor Visual Builder",
        title: "Elementor Theme Builder & Global Templates",
        instruction: "Filter templates by type (Header, Footer, Archive, Single) and manage site-wide global templates.",
        urlPath: "edit.php?post_type=elementor_library",
        action: "navigate",
        highlightSelectors: [".page-title-action", ".subsubsub", "#the-list"],
        labels: ["Add New Template", "Template Categories", "Global Templates List"],
        figureCaption: `Figure ${stepIndex - 1} — Elementor Theme Builder & Global Templates`,
        calloutNote: "Header and footer templates affect the entire site. Modify with extreme caution.",
      }
    );
  }

  sections.push({
    title: isElementor
      ? "1. Website Overview & Visual Page Builder (Elementor)"
      : "1. Website Overview & Public Architecture",
    description: "Overview of the public frontend website layout, top navigation, and visual live page builder.",
    steps: section1Steps,
  });

  // 2. Login
  sections.push({
    title: "2. System Access & Security",
    description: "Secure login procedures and dashboard access.",
    steps: [
      {
        id: `step-${stepIndex}`,
        stepNumber: stepIndex++,
        sectionTitle: "2. System Access & Security",
        title: "WordPress Admin Login Portal",
        instruction: "Enter your username [Username Field] and password [Password Field], then click Log In [Log In Button] to access the dashboard.",
        urlPath: "wp-login.php",
        action: "navigate",
        highlightSelectors: ["#user_login", "#user_pass", "#wp-submit"],
        labels: ["Username Field", "Password Field", "Log In Button"],
        figureCaption: `Figure ${stepIndex - 1} — WordPress Administrator Login Gateway`,
        calloutNote: "Never share master administrator credentials over unencrypted channels.",
      },
    ],
  });

  // 3. Dashboard (owned by the dashboard section module)
  const dashboardBuilt = buildDashboardStep(stepIndex++);
  sections.push({
    title: "3. WordPress Dashboard & Navigation",
    description: "Navigating the administrative dashboard and toolbar.",
    steps: [dashboardBuilt],
  });

  // 4. Media
  sections.push({
    title: "4. Media Asset Management & Image Guidelines",
    description: "Uploading, organizing, and optimizing images and documents.",
    steps: [
      {
        id: `step-${stepIndex}`,
        stepNumber: stepIndex++,
        sectionTitle: "4. Media Asset Management & Image Guidelines",
        title: "Media Library Grid & Asset Search",
        instruction: "Click Add New [Add Media Button] to upload files, use the search filter [Filter & Search Bar] to locate assets, or browse the media grid [Media Library Grid].",
        urlPath: "upload.php",
        action: "navigate",
        highlightSelectors: [".page-title-action", ".wp-filter", "#the-list"],
        labels: ["Add Media Button", "Filter & Search Bar", "Media Library Grid"],
        figureCaption: `Figure ${stepIndex - 1} — Media Library Grid and Search Filters`,
        calloutNote: "Always check if an image already exists in the library before uploading a duplicate.",
      },
      {
        id: `step-${stepIndex}`,
        stepNumber: stepIndex++,
        sectionTitle: "4. Media Asset Management & Image Guidelines",
        title: "Media Upload Area & Alt Text Optimization",
        instruction: "Drag files into the upload area [Drag & Drop Upload Box] or click Select Files [Select Files Button] to upload optimized imagery.",
        urlPath: "media-new.php",
        action: "navigate",
        highlightSelectors: ["#drag-drop-area", ".upload-flash-bypass"],
        labels: ["Drag & Drop Upload Box", "Select Files Button"],
        figureCaption: `Figure ${stepIndex - 1} — Media Upload Area and File Management`,
        calloutNote: "Always compress photographs below 250 KB before upload to maintain fast loading speeds.",
      },
    ],
  });

  // 5. Pages
  const pageSteps: PlanStep[] = [
    {
      id: `step-${stepIndex}`,
      stepNumber: stepIndex++,
      sectionTitle: "5. Standard Pages & Visual Page Builder",
      title: "All Pages Directory & Status",
      instruction: "Click Add New Page [Add New Page], search existing pages [Search Pages], or hover over a page in the list [Pages Directory Table] and click Edit with Elementor.",
      urlPath: "edit.php?post_type=page",
      action: "navigate",
      highlightSelectors: [".page-title-action", "#post-search-input", "#the-list"],
      labels: ["Add New Page", "Search Pages", "Pages Directory Table"],
      figureCaption: `Figure ${stepIndex - 1} — WordPress Pages Directory`,
      calloutNote: "Never delete published core pages without prior developer consultation.",
    },
    {
      id: `step-${stepIndex}`,
      stepNumber: stepIndex++,
      sectionTitle: "5. Standard Pages & Visual Page Builder",
      title: "Page Editor & Document Settings",
      instruction: "Enter the Page Title [Page Title Field], edit content [Main Content Area], and click Edit with Elementor or Publish [Publish Controls].",
      urlPath: "post-new.php?post_type=page",
      action: "navigate",
      highlightSelectors: ["#title", "#postdivrich", "#publishing-action"],
      labels: ["Page Title Field", "Main Content Area", "Publish Controls"],
      figureCaption: `Figure ${stepIndex - 1} — Page Document Settings and Publishing Controls`,
      calloutNote: "Always check the preview on both desktop and mobile before publishing live.",
    },
  ];

  sections.push({
    title: "5. Standard Pages Directory & Publishing Controls",
    description: "Finding, filtering, creating, and updating standard backend WordPress pages.",
    steps: pageSteps,
  });

  // 6. Custom Post Types
  if (customPosts.length > 0) {
    for (const cpt of customPosts.slice(0, 3)) {
      const rawName = cpt.replace(/[_-]+/g, " ");
      const formattedName = rawName.charAt(0).toUpperCase() + rawName.slice(1);

      sections.push({
        title: `6. Managing ${formattedName} Directory`,
        description: `Managing ${rawName} catalog items, custom fields, and taxonomy categories.`,
        steps: [
          {
            id: `step-${stepIndex}`,
            stepNumber: stepIndex++,
            sectionTitle: `6. Managing ${formattedName} Directory`,
            title: `All ${formattedName} Records List`,
            instruction: `Click Add New [Add New Record], search records [Search Records], or hover over a row in the table [Records List Table] to edit.`,
            urlPath: `edit.php?post_type=${cpt}`,
            action: "navigate",
            highlightSelectors: [".page-title-action", "#post-search-input", "#the-list"],
            labels: ["Add New Record", "Search Records", "Records List Table"],
            figureCaption: `Figure ${stepIndex - 1} — ${formattedName} Records Management Screen`,
            calloutNote: `Hover over any ${rawName} row to edit or view details.`,
          },
          {
            id: `step-${stepIndex}`,
            stepNumber: stepIndex++,
            sectionTitle: `6. Managing ${formattedName} Directory`,
            title: `Add New ${formattedName} - Title & Core Info`,
            instruction: `Enter the record title [Record Title Field], upload the featured image/logo [Featured Image / Logo], and click Publish [Publish Button].`,
            urlPath: `post-new.php?post_type=${cpt}`,
            action: "navigate",
            highlightSelectors: ["#title", "#postimagediv", "#publishing-action"],
            labels: ["Record Title Field", "Featured Image / Logo", "Publish Button"],
            figureCaption: `Figure ${stepIndex - 1} — ${formattedName} Entry Creation & Basic Fields`,
            calloutNote: "Use clear, concise titles matching your official marketing collateral.",
          },
          {
            id: `step-${stepIndex}`,
            stepNumber: stepIndex++,
            sectionTitle: `6. Managing ${formattedName} Directory`,
            title: `Custom Fields (ACF) & Structured Specifications`,
            instruction: `Complete custom metadata [Custom Field Inputs], brochure downloads [Specifications Panel], and click Update [Save Changes].`,
            urlPath: `post-new.php?post_type=${cpt}`,
            action: "navigate",
            highlightSelectors: [".acf-field", "#normal-sortables", "#publishing-action"],
            labels: ["Custom Field Inputs", "Specifications Panel", "Save Changes"],
            figureCaption: `Figure ${stepIndex - 1} — ${formattedName} Custom Fields & Metadata Panel`,
            calloutNote: "Review all required custom fields before publishing live.",
          },
          {
            id: `step-${stepIndex}`,
            stepNumber: stepIndex++,
            sectionTitle: `6. Managing ${formattedName} Directory`,
            title: `${formattedName} Taxonomy & Brand Categories`,
            instruction: `Enter the Category Name [Category Name], optional slug [URL Slug], and click Add New Category [Add Category Button].`,
            urlPath: (() => {
              const menuTax = (context.adminMenus || [])
                .flatMap((m) => [m.url, ...(m.subItems || []).map((s) => s.url)])
                .find((u) => u.includes("edit-tags.php") && u.includes(cpt));
              if (menuTax) return menuTax.replace(/^.*(?=edit-tags\.php)/, "");
              const discTax = (context.taxonomies || []).find((t) => t.includes(cpt) || t.startsWith(cpt.slice(0, 8)));
              return `edit-tags.php?taxonomy=${discTax || `${cpt}-category`}&post_type=${cpt}`;
            })(),
            action: "navigate",
            highlightSelectors: ["#tag-name", "#tag-slug", "#submit"],
            labels: ["Category Name", "URL Slug", "Add Category Button"],
            figureCaption: `Figure ${stepIndex - 1} — ${formattedName} Taxonomy & Categories Management`,
            calloutNote: "Avoid creating near-duplicate categories to prevent cluttered navigation.",
          },
        ],
      });
    }
  }

  // 7. WooCommerce
  if (isWoo && (context.postTypes || []).includes("product")) {
    sections.push({
      title: "7. WooCommerce Products & Inventory",
      description: "Managing simple and variable products, prices, and stock.",
      steps: [
        {
          id: `step-${stepIndex}`,
          stepNumber: stepIndex++,
          sectionTitle: "7. WooCommerce Products & Inventory",
          title: "Product Listing and Filters",
          instruction: "Click Add Product [Add Product], search items [Search Products], or filter by product category [Products Catalog].",
          urlPath: "edit.php?post_type=product",
          action: "navigate",
          highlightSelectors: [".page-title-action", "#post-search-input", "#the-list"],
          labels: ["Add Product", "Search Products", "Products Catalog"],
          figureCaption: `Figure ${stepIndex - 1} — WooCommerce Product Catalog`,
          calloutNote: "Hover over any product to reveal the Edit button.",
        },
        {
          id: `step-${stepIndex}`,
          stepNumber: stepIndex++,
          sectionTitle: "7. WooCommerce Products & Inventory",
          title: "Editing Product Data and Categories",
          instruction: "Enter Product Title [Product Title], configure Product Data tabs [Product Data Panel], and click Update / Publish [Publish Button].",
          urlPath: "post-new.php?post_type=product",
          action: "navigate",
          highlightSelectors: ["#title", "#woocommerce-product-data", "#publishing-action"],
          labels: ["Product Title", "Product Data Panel", "Publish Button"],
          figureCaption: `Figure ${stepIndex - 1} — Product Editor, Data Panel, and Category metabox`,
          calloutNote: "Use the blue Update/Publish button only after reviewing all fields.",
        },
      ],
    });
  }

  // 8. News
  sections.push({
    title: "8. News & Company Announcements",
    description: "Publishing company announcements, press releases, and articles.",
    steps: [
      {
        id: `step-${stepIndex}`,
        stepNumber: stepIndex++,
        sectionTitle: "8. News & Company Announcements",
        title: "News Articles & Posts Management",
        instruction: "Click Add New Post [Add New Post], search existing articles [Search Articles], or manage records in the table [Articles List Table].",
        urlPath: "edit.php",
        action: "navigate",
        highlightSelectors: [".page-title-action", "#post-search-input", "#the-list"],
        labels: ["Add New Post", "Search Articles", "Articles List Table"],
        figureCaption: `Figure ${stepIndex - 1} — News Articles & Announcements List`,
        calloutNote: "Always set a high-resolution Featured Image for social media thumbnail generation.",
      },
    ],
  });

  // 9. Menus
  sections.push({
    title: "9. Header Navigation & Menu Management",
    description: "Updating header menus, reordering links, and creating sub-menu dropdowns.",
    steps: [
      {
        id: `step-${stepIndex}`,
        stepNumber: stepIndex++,
        sectionTitle: "9. Header Navigation & Menu Management",
        title: "Navigation Menus Configuration",
        instruction: "Select the menu to edit [Select Menu Dropdown], select pages to add [Add Pages Accordion], drag to reorder/indent [Menu Items Tree], and click Save Menu [Save Menu Button].",
        urlPath: "nav-menus.php",
        action: "navigate",
        highlightSelectors: ["#select-nav-menu", "#add-page", "#menu-to-edit", "#save_menu_header"],
        labels: ["Select Menu Dropdown", "Add Pages Accordion", "Menu Items Tree", "Save Menu Button"],
        figureCaption: `Figure ${stepIndex - 1} — WordPress Menus Editor`,
        calloutNote: "Indent an item slightly to the right to create a dropdown child item.",
      },
    ],
  });

  // 10. Forms
  if (formPluginMenu) {
    let formUrl = formPluginMenu.url;
    let entriesUrl = formPluginMenu.url;
    if (formPluginMenu.subItems && formPluginMenu.subItems.length > 0) {
      const entriesSub = formPluginMenu.subItems.find((s) =>
        /entries|submission|inquiry|message/i.test(s.title) || /entries|submission|flamingo/i.test(s.url)
      );
      if (entriesSub) entriesUrl = entriesSub.url;
      const formsSub = formPluginMenu.subItems.find((s) =>
        /forms|all forms/i.test(s.title) || /forms/i.test(s.url)
      );
      if (formsSub) formUrl = formsSub.url;
    }

    sections.push({
      title: "10. Customer Inquiries & Lead Management",
      description: "Viewing customer submissions, quote inquiries, and exporting leads to CSV.",
      steps: [
        {
          id: `step-${stepIndex}`,
          stepNumber: stepIndex++,
          sectionTitle: "10. Customer Inquiries & Lead Management",
          title: "Form Entries & Inquiries Table",
          instruction: `Review customer inquiry records in the table [Inquiries Table] and click Export CSV [Export CSV] for sales follow-up.`,
          urlPath: entriesUrl,
          action: "navigate",
          highlightSelectors: [".page-title-action", ".wp-list-table", ".tablenav"],
          labels: ["Export CSV", "Inquiries Table", "Filter Controls"],
          figureCaption: `Figure ${stepIndex - 1} — Form Inquiries & Submissions List`,
          calloutNote: "Download CSV regularly for sales and customer follow-up.",
        },
        {
          id: `step-${stepIndex}`,
          stepNumber: stepIndex++,
          sectionTitle: "10. Customer Inquiries & Lead Management",
          title: "Form Field & Email Notification Settings",
          instruction: `Open the form builder [Forms List] to configure notification recipient email addresses and custom confirmation messages [Add New Form].`,
          urlPath: formUrl,
          action: "navigate",
          highlightSelectors: [".page-title-action", ".wp-list-table"],
          labels: ["Add New Form", "Forms List"],
          figureCaption: `Figure ${stepIndex - 1} — Form Configuration and Notification Settings`,
          calloutNote: "Ensure recipient email addresses are verified and free of typos.",
        },
      ],
    });
  }

  // 11. SEO
  sections.push({
    title: "11. Search Engine Optimization (SEO) & Social Sharing",
    description: "Configuring meta titles, descriptions, and OpenGraph social previews.",
    steps: [
      {
        id: `step-${stepIndex}`,
        stepNumber: stepIndex++,
        sectionTitle: "11. Search Engine Optimization (SEO) & Social Sharing",
        title: "SEO Meta Tags & Social Snippet Configuration",
        instruction: "Configure the Focus Keyphrase [Focus Keyphrase], Meta Title & Description [SEO Meta Snippet], and Social Share Image [Social Share Preview] for optimal search rankings.",
        urlPath: seoMenu ? seoMenu.url : "index.php",
        action: "navigate",
        highlightSelectors: ["#wpseo-meta-section-content", "#rank_math_metabox", "#wpbody-content"],
        labels: ["Focus Keyphrase", "SEO Meta Snippet", "Social Share Preview"],
        figureCaption: `Figure ${stepIndex - 1} — SEO Meta Tags and Social Snippet Configuration`,
        calloutNote: "Keep meta descriptions between 150–160 characters for best Google display.",
      },
    ],
  });

  // 12. Cache
  sections.push({
    title: "12. Publishing Workflow & Cache Purge",
    description: "Purging server-side cache and verifying live site updates.",
    steps: [
      {
        id: `step-${stepIndex}`,
        stepNumber: stepIndex++,
        sectionTitle: "12. Publishing Workflow & Cache Purge",
        title: "Cache Purge & Live Verification Controls",
        instruction: "After publishing changes, hover over the Cache Purge tool in the top bar [Cache Purge Button] -> click Purge All, then click View Site [View Live Site] in Incognito.",
        urlPath: "index.php",
        action: "navigate",
        highlightSelectors: ["#wp-admin-bar-litespeed-menu", "#wp-admin-bar-wp-rocket", "#wpadminbar"],
        labels: ["Cache Purge Button", "View Live Site"],
        figureCaption: `Figure ${stepIndex - 1} — WordPress Cache Purge & Verification Controls`,
        calloutNote: "Always verify live site appearance in an Incognito/Private browser window after purging cache.",
      },
    ],
  });

  if (guidebookSectionScope() === "entry") {
    // section-3-entry.ts only: pages directory, pages row, live button.
    const s3 = section3.buildSteps(context, 1);
    const steps = s3.steps;
    steps.forEach((st, i) => {
      st.stepNumber = i + 1;
      st.figureCaption = st.figureCaption.replace(/^Figure\s+\d+/, `Figure ${i + 1}`);
    });
    return {
      prompt,
      guideTitle: `${context.siteTitle || "WordPress"} Website User Guide`,
      summary: "Pages and entry methods only: directory, pages row, live button.",
      targetAudience: "Client content managers",
      sections: [
        {
          title: "3. Pages & Content",
          description: "Finding pages and opening them in Elementor.",
          steps,
        },
      ],
    };
  }

  if (guidebookSectionScope() === "elementor-tasks") {
    // Editing tasks: el2 always; el3–el9 only when ELEMENTOR_TASKS_EXTRA=1.
    // Steps pointed at this site's editor, figures renumbered continuous.
    const builders = [
      buildEl2Steps,
      ...(elementorTasksExtra()
        ? [
            buildEl3Steps, buildEl4Steps, buildEl5Steps,
            buildEl6Steps, buildEl7Steps, buildEl8Steps, buildEl9Steps,
          ]
        : []),
    ];
    const steps: PlanStep[] = [];
    const editorUrl = context.elementorUrl || undefined;
    for (const build of builders) {
      const part = build(steps.length + 1);
      for (const st of part.steps) {
        if (editorUrl) st.urlPath = editorUrl;
      }
      steps.push(...part.steps);
    }
    steps.forEach((st, i) => {
      st.stepNumber = i + 1;
      st.figureCaption = st.figureCaption.replace(/^Figure\s+\d+/, `Figure ${i + 1}`);
    });
    return {
      prompt,
      guideTitle: `${context.siteTitle || "WordPress"} Website User Guide`,
      summary: "Elementor editing tasks only: navigator through history.",
      targetAudience: "Client content managers",
      sections: [
        {
          title: "Elementor Editing Tasks",
          description: "Task-based Elementor workflows with annotated screenshots.",
          steps,
        },
      ],
    };
  }

  if (guidebookSectionScope() === "elementor1") {
    // Editor overview only: the el1 steps, pointed at this site's editor.
    const el1 = buildEl1Steps(1);
    const editorUrl = context.elementorUrl || undefined;
    for (const st of el1.steps) {
      if (editorUrl) st.urlPath = editorUrl;
    }
    el1.steps.forEach((st, i) => {
      st.stepNumber = i + 1;
      st.figureCaption = st.figureCaption.replace(/^Figure\s+\d+/, `Figure ${i + 1}`);
    });
    return {
      prompt,
      guideTitle: `${context.siteTitle || "WordPress"} Website User Guide`,
      summary: "Section 4 only: Elementor editor overview.",
      targetAudience: "Client content managers",
      sections: [
        {
          title: "4. Elementor Editor Overview",
          description: "Tour of the Elementor editor: top bar, panel, canvas.",
          steps: el1.steps,
        },
      ],
    };
  }

  if (guidebookSectionScope() === "elementor-widgets") {
    // Widget panel, search + grid only (tabs/Globals dropped from the guide).
    const el10 = buildEl10Steps(1);
    const wanted = new Set(["el10-search", "el10-grid"]);
    const kept = el10.steps.filter((st) => wanted.has(st.id));
    const editorUrlW = context.elementorUrl || undefined;
    for (const st of kept) {
      if (editorUrlW) st.urlPath = editorUrlW;
    }
    kept.forEach((st, i) => {
      st.stepNumber = i + 1;
      st.figureCaption = st.figureCaption.replace(/^Figure\s+\d+/, `Figure ${i + 1}`);
    });
    return {
      prompt,
      guideTitle: `${context.siteTitle || "WordPress"} Website User Guide`,
      summary: "Widget panel only: search, grid.",
      targetAudience: "Client content managers",
      sections: [
        {
          title: "Widget Panel (Left Sidebar)",
          description: "Tour of the left Elements panel: search, grid.",
          steps: kept,
        },
      ],
    };
  }

  if (guidebookSectionScope() === "elementor-responsive") {
    // Responsive switcher only: devices — pointed at this site's editor.
    const el11 = buildEl11Steps(1);
    const editorUrlR = context.elementorUrl || undefined;
    for (const st of el11.steps) {
      if (editorUrlR) st.urlPath = editorUrlR;
    }
    el11.steps.forEach((st, i) => {
      st.stepNumber = i + 1;
      st.figureCaption = st.figureCaption.replace(/^Figure\s+\d+/, `Figure ${i + 1}`);
    });
    return {
      prompt,
      guideTitle: `${context.siteTitle || "WordPress"} Website User Guide`,
      summary: "Responsive switcher only: Desktop, Tablet, Mobile preview icons.",
      targetAudience: "Client content managers",
      sections: [
        {
          title: "Responsive Mode Switcher",
          description: "Top-bar device preview icons.",
          steps: el11.steps,
        },
      ],
    };
  }

  if (guidebookSectionScope() === "section2" || guidebookSectionScope() === "section3") {
    // Section-by-section mode: the scoped plan is composed directly from the
    // section modules (section-1, then section-2, then section-3), renumbered
    // so figures stay continuous. No legacy plan content leaks in.
    const scope = guidebookSectionScope();
    let idx = 1;
    const s1 = section1.buildSteps(context, idx);
    idx = s1.nextIndex;
    const steps: PlanStep[] = [...s1.steps];
    const s2 = section2.buildSteps(context, idx);
    idx = s2.nextIndex;
    steps.push(...s2.steps);
    if (scope === "section3") {
      const s3 = section3.buildSteps(context, idx);
      idx = s3.nextIndex;
      steps.push(...s3.steps);
      const el1 = buildEl1Steps(idx);
      idx = el1.nextIndex;
      // Point overview steps at this site's editor, not the gx default.
      const editorUrl = context.elementorUrl || undefined;
      for (const st of el1.steps) {
        if (st.id.startsWith("el1-") && editorUrl) st.urlPath = editorUrl;
      }
      steps.push(...el1.steps);
    }
    steps.forEach((st, i) => {
      st.stepNumber = i + 1;
      st.figureCaption = st.figureCaption.replace(/^Figure\s+\d+/, `Figure ${i + 1}`);
    });
    return {
      prompt,
      guideTitle: `${context.siteTitle || "WordPress"} Website User Guide`,
      summary: scope === "section3"
        ? "Sections 1–3 only: access, WordPress dashboard, and pages content routes."
        : "Sections 1–2 only: access and the WordPress dashboard.",
      targetAudience: "Client content managers",
      sections: [
        {
          title: "1–3. Getting Started & Content Basics",
          description: "Access, dashboard navigation, and page entry routes.",
          steps,
        },
      ],
    };
  }

  if (guidebookSectionScope() === "guide") {
    // Full combined guide: steps come from guideSections(context) (same list
    // the synthesizer renders), so plan and guide can never drift apart.
    // Optional chapters are included only when the site has the plugin.
    const sections = guideSections(context, undefined, selection);
    const editorUrl = context.elementorUrl || undefined;
    const steps = planGuideSteps(context, (part) => {
      for (const st of part) {
        if (/^el\d+-/.test(st.id) && editorUrl) st.urlPath = editorUrl;
      }
    }, sections);
    const renderedChapters = sections.filter((entry) => entry.renderGuide)
      .map((entry) => entry.title)
      .join(", ");
    return {
      prompt,
      guideTitle: `${context.siteTitle || "WordPress"} Website User Guide`,
      summary: renderedChapters ? `Combined guide: ${renderedChapters}.` : "Combined guide.",
      targetAudience: "Client content managers",
      capabilities: detectCapabilities(context),
      ...(selection ? { guideProfile: selection.profile, guideAddons: selection.addons } : {}),
      sections: [
        {
          title: "Website Operations Handbook",
          description: "Section-by-section visual guide, one file per workflow.",
          steps,
        },
      ],
    };
  }

  return {
    prompt,
    guideTitle: `${context.siteTitle || "WordPress"} Website User Guide`,
    summary: `Comprehensive master user manual covering architecture, content management, media, custom post types, and publishing workflows.`,
    targetAudience: "Website Administrator & Content Manager",
    sections,
  };
}

export function generateHeuristicPlan(
  prompt: string,
  context: SiteDiscoveryContext
): AutomationPlan {
  return generateDeterministicPlan(prompt, context);
}
