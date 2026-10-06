import { callLlm, detectLlmConfig } from "./provider";
import type { AutomationPlan, PlanStep, SiteDiscoveryContext } from "./planner";
import { guidebookSectionScope } from "./planner";
import { elementorTasksExtra } from "../sections/types";
import { detectWebsiteArchetype, ARCHETYPE_BLUEPRINTS } from "./archetypes";
import type { SiteSystemUnderstanding } from "./system-understanding";
import type { VisualReview } from "./visual-review";
import type { GuideQualityReport } from "./quality-review";
import { section2, renderControlRoomSection } from "../sections/section-2";
import { renderWelcomeSection } from "../sections/section-1";
import { findArrivalElementorExecutedStep, isEntryMethodB, renderArrivalElementor, renderEntryMethodA, renderEntryMethodB } from "../sections/section-3-entry";
import { isEl1Step, renderEditorOverview } from "../sections/section-3-elementor-1";
import { isEl10Step, renderWidgetsPanel } from "../sections/section-3-elementor-10";
import { isEl11Step, renderResponsiveSwitcher } from "../sections/section-3-elementor-11";
import { isEl2Step, renderNavigatorSection } from "../sections/section-3-elementor-2";
import { isEl3Step, renderInlineTextSection } from "../sections/section-3-elementor-3";
import { isEl4Step, renderChangeImagesSection } from "../sections/section-3-elementor-4";
import { isEl5Step, renderButtonsSection } from "../sections/section-3-elementor-5";
import { isEl6Step, renderSectionsManage } from "../sections/section-3-elementor-6";
import { isEl7Step, renderDuplicateSection } from "../sections/section-3-elementor-7";
import { isEl8Step, renderSaveStatesSection } from "../sections/section-3-elementor-8";
import { isEl9Step, renderHistorySection } from "../sections/section-3-elementor-9";

/** Section-owned task matchers el2–el9, claimed before any generic take. */
const TASK_MATCHERS = [isEl2Step, isEl3Step, isEl4Step, isEl5Step, isEl6Step, isEl7Step, isEl8Step, isEl9Step];
import { findSectionExecuted, frontendEntryMatchers } from "../sections/frontend-entry";

export interface ExecutedStep {
  step: PlanStep;
  screenshotUrl?: string;
  fullPageScreenshotUrl?: string;
  focusScreenshotUrl?: string;
  success: boolean;
  error?: string;
  pageTitle?: string;
  currentUrl?: string;
  evidenceQuality?: "usable" | "weak" | "excluded";
  exclusionReason?: string;
  visualReview?: VisualReview;
  evidence?: {
    buttons: string[];
    headings: string[];
    tableRows: string[];
    tabs: string[];
    screenType?: string;
    adapter?: string;
    customPostType?: string;
    productType?: string;
    visibleTextHints?: string[];
    aiControls?: Array<{
      label: string;
      whatItIs: string;
      whenToUse: string;
      howToUse: string[];
      proTip?: string;
    }>;
    annotatedLabels?: string[];
  };
}

export interface GuidebookOutput {
  title: string;
  summary: string;
  markdown: string;
  stepsCount: number;
  readTimeMinutes: number;
  archetype: string;
  qualityReport?: GuideQualityReport;
  sections: Array<{
    title: string;
    description?: string;
    stepsCount: number;
  }>;
}

/**
 * Synthesizes executed browser evidence and discovered context into an enterprise-grade
 * Website User Guidebook matching the official Shinjiru Technology handbook standard.
 */
export async function synthesizeGuidebook(
  plan: AutomationPlan,
  executedSteps: ExecutedStep[],
  context: SiteDiscoveryContext,
  understanding?: SiteSystemUnderstanding,
): Promise<GuidebookOutput> {
  const archetypeKey = detectWebsiteArchetype(
    context.detectedComponents,
    context.postTypes,
    context.adminMenus
  );
  const blueprint = ARCHETYPE_BLUEPRINTS[archetypeKey];

  const llmConfig = detectLlmConfig();
  // Section-by-section mode renders Section 1 deterministically, never via LLM.
  if (llmConfig && llmConfig.apiKey && guidebookSectionScope() === "all") {
    try {
      return await synthesizeWithLlm(plan, executedSteps, context, blueprint, understanding);
    } catch (err) {
      console.warn("LLM guidebook synthesis failed, falling back to structured beginner synthesizer:", err);
    }
  }

  return synthesizeBeginnerGuidebook(plan, executedSteps, context, blueprint, understanding);
}

async function synthesizeWithLlm(
  plan: AutomationPlan,
  executedSteps: ExecutedStep[],
  context: SiteDiscoveryContext,
  blueprint: typeof ARCHETYPE_BLUEPRINTS[keyof typeof ARCHETYPE_BLUEPRINTS],
  understanding?: SiteSystemUnderstanding,
): Promise<GuidebookOutput> {
  const domain = new URL(context.siteUrl).hostname.replace(/^www\./i, "");

  const systemPrompt = `You are the Lead Documentation Architect and Senior Web Designer at Shinjiru Technology.
Your task is to generate a professional, crystal-clear, beginner-first Website Operations Handbook in Markdown for ${domain}.
Write for a non-technical client with zero IT background. Treat the client with complete hand-holding clarity ("teach them step-by-step like a beginner"): where to look, which menu to click, which button to press, and how to verify.

CRITICAL CLIENT HAND-HOLDING RULES:
- PRIORITIZE THE DESIGNER'S REQUESTED GOAL AND CUSTOM PROMPT. If the user requested deep Elementor coverage, dedicate a full picture-by-picture section explaining every single Elementor screen and control.
- Write numbered micro-steps for every task (e.g. "Step 1: Look at the black left sidebar. Click on **Pages** ➔ **All Pages** [Pages Directory Table].").
- Every step instruction must explicitly reference on-screen callouts using square brackets: "[Username Field]", "[Log In Button]", "[Widget Library]", "[Visual Canvas]", "[Update / Publish]".
- NEVER use circled numbers like (①, ②, ③, ④) anywhere. Use bracketed labels or FontAwesome names instead.
- Do not dump lists of random buttons or promotional nag notices. Never mention ratings ("Rate Now"), price offers ("$4,152"), or upgrade nags.
- For EVERY captured screenshot provided, embed the markdown image with its Figure caption:
  ![Figure X — Caption](<screenshotUrl>)
  *Figure X — Caption*
- Include the "DO NOT TOUCH" Red List Matrix (Plugins, Themes, Permalinks, ACF Field Groups, Direct Code) explaining why non-technical users must not edit these.
- Include the 8 Golden Rules of Safe Editing (Always preview, paste plain text with Ctrl+Shift+V, compress images under 250KB, purge cache, check in Incognito).
- Include the Recommended Image Dimensions Table for ${blueprint.label}.

MANDATORY FRESH TABLE OF CONTENTS STRUCTURE (Follow exactly. Elementor is the primary focus):

PART I: GETTING STARTED & SAFETY
  1. Welcome, Purpose & The "DO NOT TOUCH" Red List Matrix
     - What this website is and what non-technical staff can safely edit
     - The 5 critical restricted areas (Plugins, Themes, Permalinks, ACF field groups, Direct code)
     - 8 Golden Rules of Safe Content Management
  2. System Access & WordPress Control Room
     - Secure login steps with screenshot of wp-login.php (username field, password field, login button)
     - Anatomy of the Admin Control Room (Left Sidebar modules vs. Top Admin Bar shortcuts)
     - Navigating back to dashboard vs. visiting live site

PART II: THE ELEMENTOR VISUAL BUILDER MASTERCLASS (MAIN FOCUS — DEDICATE MOST SPACE HERE)
  3. Elementor Visual Builder: What It Is & Two Entry Methods
     - What Elementor is and why the site uses visual editing instead of raw HTML
     - Entry Method A: From the Live Website — click "Edit with Elementor" in the top black admin bar (screenshot)
     - Entry Method B: From WordPress Backend — Pages → All Pages → hover row → "Edit with Elementor" (screenshot)
  4. Anatomy of the Elementor Workspace
     - The Left Settings/Widget Panel (widget library, inspector tabs: Content, Style, Advanced)
     - The Central Live Canvas (click any element to edit it directly)
     - The Floating Navigator/Structure outline tree
     - Publishing controls: green Update button, Draft/Save, Revision History
     (Include screenshot of full Elementor workspace anatomy)
  5. Practical Editing: Text, Headings & Buttons
     - Clicking a heading or paragraph on canvas to edit text in the left Content tab
     - Changing button labels and URLs (Content tab → Link field)
     - Style tab: adjusting font size, color, alignment without touching code
     (Include Elementor Widget Inspector screenshot)
  6. Practical Editing: Images, Banners & Visual Media
     - Clicking an Image widget on canvas → Content tab → Choose Image
     - Selecting from Media Library or uploading new optimized image
     - Correct image dimensions by location (Hero: 1920×800, Cards: 800×600, Logos: transparent PNG)
  7. Structure & Navigator: Selecting & Reordering Sections
     - Opening the Structure/Navigator panel (screenshot)
     - Clicking a row in the tree to select hard-to-reach nested sections
     - Safely reordering sections by dragging in the tree
  8. Responsive Design: Mobile (375px) & Tablet Verification
     - Toggling Responsive Mode switcher in Elementor bottom toolbar (screenshot)
     - Switching between Desktop/Tablet/Mobile views
     - Mobile-only adjustments that don't affect desktop layout
  9. Safe Recovery & Publishing: History, Undo & Update
     - Ctrl+Z for instant undo while editing
     - Revision History panel for reverting to earlier saves
     - Draft vs Published: save privately then go live when ready
     - Clicking the green Update button to publish changes

PART III: CONTENT & INQUIRY MANAGEMENT
  10. Managing Pages & Document Settings
      - When to edit page settings (slug, SEO title, featured image) vs. Elementor page content
      - All Pages list: searching, finding draft vs. published, viewing Quick Edit
  11. Media Library & Upload Best Practices
      - Step-by-step upload procedure (Media → Library → Add New)
      - File naming conventions (lowercase hyphens, no spaces), compression under 250 KB
      - Filling in Alt Text for every image (SEO + accessibility compliance)
  12. Dynamic Content & Customer Inquiries (adapt to the detected site content)
      - Accessing and reading inbound form submissions/inquiries
      - Exporting entries to CSV for offline review or CRM import
      - Managing site-specific custom content (products, partner directory, services catalog, etc.)
  13. Site Navigation & Menus
      - Appearance → Menus: adding pages, creating dropdown sub-items, saving
      - Warning: never rename menu locations or delete existing registered menus

PART IV: PUBLISHING & EMERGENCY RECOVERY
  14. The 3-Step Publishing Verification Routine & Cache Purge
      - After publishing: purge cache plugin, wait 10 seconds, open Incognito window and verify
  15. Emergency Troubleshooting & Agency Support Contacts
      - Troubleshooting table: changes not showing, broken layout, 404 errors, white screen
      - Shinjiru Technology contact details

CRITICAL WRITING RULES:
- PRIORITIZE THE DESIGNER'S REQUESTED GOAL AND CUSTOM PROMPT AT ALL TIMES.
- Elementor sections (3–9) must be the most detailed, most thorough sections with step-by-step instructions.
- Write numbered micro-steps for every task. Be hand-holding specific: name the exact menu, exact button, exact sidebar panel.
- Connect sections with smooth transitional paragraphs — never abruptly jump to a completely different topic.
- NEVER use double-numbering like "1. 1. Click..." in lists.
- NEVER output generic phrases like "The primary interactive control for managing Panel."
- Never mention promotional nags, plugin upgrade notices, pricing, or third-party ads.
- Write for a non-technical business owner/office manager — no IT jargon, explain everything simply.

Write in crisp, encouraging, professional English.`;

  const stepsSummary = executedSteps.filter((item) => !isWeakGuideEvidence(item)).map((item, idx) => ({
    stepNumber: idx + 1,
    title: item.step.title,
    section: item.step.sectionTitle,
    instruction: item.step.instruction,
    callout: item.step.calloutNote,
    screenshotUrl: item.screenshotUrl,
    pageTitle: item.pageTitle,
    url: item.currentUrl,
    evidence: item.evidence,
  }));

  const userContent = `DESIGNER'S SPECIAL INSTRUCTION / GOAL:
"${plan.prompt || "Document WordPress administration and Elementor visual page building"}"

SITE CONTEXT:
- Domain: ${domain}
- Full URL: ${context.siteUrl}
- Archetype: ${blueprint.label} (${blueprint.description})
- Detected Components: ${JSON.stringify(context.detectedComponents)}
- Custom Post Types: ${JSON.stringify(context.postTypes)}
- System Understanding: ${JSON.stringify(understanding, null, 2)}
- Captured Step Screenshots (${stepsSummary.length} total): ${JSON.stringify(stepsSummary, null, 2)}

Generate the complete, publication-ready Master Website Handbook embedding all captured figures.`;

  const markdown = await callLlm(
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ],
    { temperature: 0.2, maxTokens: 8000 }
  );

  // Validate that the LLM output is not truncated and contains the full enterprise handbook structure
  const hasFooter = /Shinjiru Technology|contactus@shinjiru\.com\.my/i.test(markdown);
  const hasSupportSection = /## 15\.|## 14\.|Technical Support|Emergency Troubleshooting/i.test(markdown);
  const isTooShort = executedSteps.length >= 8 && markdown.length < 12_000;

  if (!hasFooter || !hasSupportSection || isTooShort) {
    throw new Error(
      `LLM generated incomplete guidebook (length: ${markdown.length} chars, hasFooter: ${hasFooter}, hasSupportSection: ${hasSupportSection}). Falling back to comprehensive beginner synthesizer.`
    );
  }

  return {
    title: `Website Handbook for ${domain}`,
    summary: `Comprehensive master user guide for managing ${domain} (${blueprint.label}). Prompt: "${plan.prompt}"`,
    markdown: sanitizeGuidebookMarkdown(markdown),
    stepsCount: executedSteps.length,
    readTimeMinutes: Math.max(12, Math.ceil(markdown.split(/\s+/).length / 200)),
    archetype: blueprint.archetype,
    sections: plan.sections.map((s) => ({
      title: s.title,
      description: s.description,
      stepsCount: s.steps.length,
    })),
  };
}

function cleanGuideText(value?: string): string {
  return (value || "").replace(/\s+/g, " ").trim();
}

function normalizeStepKey(step: ExecutedStep): string {
  const isElementor = (step.currentUrl || step.step.urlPath || "").includes("action=elementor") || /elementor/i.test(step.step.title);
  if (isElementor) {
    return `${step.step.sectionTitle}|${step.step.id}|${cleanGuideText(step.step.title).toLowerCase()}`;
  }
  const url = (step.currentUrl || step.step.urlPath || "").toLowerCase().replace(/([?&](post|product|item|paged)=)[^&]+/g, "$1*");
  const title = cleanGuideText(step.step.title || step.pageTitle).toLowerCase();
  return `${step.step.sectionTitle}|${url}|${title}`;
}

function isWeakGuideEvidence(step: ExecutedStep): boolean {
  // Excluded steps carrying an exact reason are evidence of failure, not
  // weak evidence: they must survive so renderers print the specific
  // missing-figure note instead of the generic template.
  if (!step.success) return !step.exclusionReason;
  if (!step.screenshotUrl && !step.fullPageScreenshotUrl) return !step.exclusionReason;
  if (step.visualReview && (!step.visualReview.accepted || step.visualReview.score < Number(process.env.AI_MIN_VISUAL_SCORE || 80))) return true;
  const isElementor = (step.currentUrl || step.step.urlPath || "").includes("action=elementor") || /elementor/i.test(step.step.title);
  if (isElementor) return false;
  const combined = `${step.step.title} ${step.pageTitle || ""} ${step.currentUrl || ""} ${step.evidence?.headings.join(" ") || ""}`.toLowerCase();
  return /\b(loading|please wait|error|not found|forbidden|unauthorized|blank|untitled)\b/.test(combined);
}

function selectGuideSteps(executedSteps: ExecutedStep[]): ExecutedStep[] {
  const selected = new Map<string, ExecutedStep>();
  for (const step of executedSteps) {
    if (isWeakGuideEvidence(step)) continue;
    const key = normalizeStepKey(step);
    const existing = selected.get(key);
    if (!existing) {
      selected.set(key, step.success ? { ...step, evidenceQuality: "usable" } : step);
      continue;
    }

    const existingScore =
      (existing.screenshotUrl ? 2 : 0) +
      (existing.focusScreenshotUrl ? 2 : 0) +
      (existing.evidence?.buttons.length || 0) +
      (existing.evidence?.headings.length || 0);
    const nextScore =
      (step.screenshotUrl ? 2 : 0) +
      (step.focusScreenshotUrl ? 2 : 0) +
      (step.evidence?.buttons.length || 0) +
      (step.evidence?.headings.length || 0);
    if (nextScore > existingScore) {
      // Never replace a rendered figure with a URL-less exclusion: the
      // missing-note path is a fallback, not an upgrade.
      const existingHasShot = Boolean(existing.screenshotUrl || existing.fullPageScreenshotUrl);
      const nextHasShot = Boolean(step.screenshotUrl || step.fullPageScreenshotUrl);
      if (existingHasShot && !nextHasShot) continue;
      selected.set(key, step.success ? { ...step, evidenceQuality: "usable" } : step);
    }
  }
  return [...selected.values()];
}

function identityHaystack(step: ExecutedStep): string {
  return `${step.step.urlPath} ${step.currentUrl || ""} ${step.step.title} ${step.step.targetSelector || ""} ${(step.step.labels || []).join(" ")} ${(step.step.highlightSelectors || []).join(" ")}`;
}

function findGuideStep(
  steps: ExecutedStep[],
  usedStepIds: Set<string>,
  pattern: RegExp,
  exclude?: RegExp,
  scope: "full" | "identity" = "full",
): ExecutedStep | undefined {
  return steps.find((step) => {
    if (usedStepIds.has(step.step.id)) return false;
    // Narrow scope: section titles and instructions routinely mention
    // Elementor/login in passing, so exclusions (and the top-bar Elementor
    // match) only consider step identity fields.
    if (exclude && exclude.test(identityHaystack(step))) return false;
    const haystack = scope === "identity"
      ? identityHaystack(step)
      : `${identityHaystack(step)} ${step.step.sectionTitle} ${step.pageTitle || ""} ${step.step.figureCaption || ""} ${step.step.instruction || ""} ${step.step.calloutNote || ""}`;
    return pattern.test(haystack);
  });
}


/**
 * Deterministic Markdown sanitizer & heading renumberer.
 * Guarantees that all major sections (## N.) and subsections (### N.M)
 * are strictly consecutive without any missing numbers or gaps.
 */
export function sanitizeGuidebookMarkdown(rawMarkdown: string): string {
  if (!rawMarkdown) return "";

  const lines = rawMarkdown.split("\n");
  const processedLines: string[] = [];
  let currentMajorSection = 0;
  let currentSubSection = 1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Check for major heading: e.g. "## 6. Standard Pages & Visual Page Builder"
    const majorMatch = line.match(/^##\s+(\d+)\.\s*(.*)$/);
    if (majorMatch) {
      currentMajorSection = parseInt(majorMatch[1], 10);
      currentSubSection = 1;
      processedLines.push(line);
      continue;
    }

    // Check for numbered subsection heading: e.g. "### 6.5 Elementor Full Visual Workspace Anatomy" or "### 6.1 Method 1..."
    const subMatch = line.match(/^###\s+(\d+)\.(\d+)\s*(.*)$/);
    if (subMatch && currentMajorSection > 0) {
      const titleText = subMatch[3].trim();
      const renumberedHeading = `### ${currentMajorSection}.${currentSubSection} ${titleText}`;
      currentSubSection++;
      processedLines.push(renumberedHeading);
      continue;
    }

    processedLines.push(line);
  }

  // Deduplicate excessive blank lines (more than 2 consecutive)
  let cleanMd = processedLines.join("\n");
  cleanMd = cleanMd.replace(/\n{4,}/g, "\n\n\n");

  return cleanMd;
}

/**
 * Explains a screenshot failure in simple English for non-technical readers.
 * Takes the exact technical reason from the scan (timeout, loading shell,
 * visual rejection, wrong page, etc.) and returns one short plain sentence.
 * No log names, no re-run instructions — just what happened.
 */
export function missingPhotoSimpleReason(rawReason?: string): string {
  const r = (rawReason || "").toLowerCase();
  if (!r.trim()) return "We could not take a photo for this step.";
  if (r.includes("took too long") || r.includes("timed out") || r.includes("timeout") || r.includes("rendering delay") || r.includes("page rendering delay"))
    return "The page took too long to load, so the photo could not be taken.";
  if (r.includes("still loading") || r.includes("loading screen") || r.includes("loading shell") || r.includes("not rendered") || r.includes("not render") || r.includes("loader"))
    return "The editor was still loading, so the photo could not be taken yet.";
  if (r.includes("can't edit") || r.includes("cant edit") || r.includes("safe mode") || r.includes("gave up loading"))
    return "The editor showed an error and could not open.";
  if (r.includes("preview frame is empty") || r.includes("empty with no editor") || r.includes("no elementor content") || r.includes("no editor content"))
    return "The preview area was empty, so there was nothing to show.";
  if (r.includes("could not be inspected") || r.includes("could not be checked"))
    return "The page could not be checked before taking the photo.";
  if (r.includes("editor failed to load") || r.includes("wedged") || r.includes("unresponsive to inspection") || r.includes("trend "))
    return "The editor did not finish loading.";
  if (r.includes("invalid post type")) return "WordPress could not find this type of content.";
  if (r.includes("invalid taxonomy")) return "WordPress could not find this category.";
  if (r.includes("blocked access") || r.includes("not allowed") || r.includes("higher level of permission") || r.includes("cheatin"))
    return "WordPress did not allow access to this page.";
  if (r.includes("critical error") || r.includes("fatal error") || r.includes("database error") || r.includes("error page instead"))
    return "WordPress showed an error page instead.";
  if (r.includes("wrong page") || r.includes("different screen") || r.includes("expected ") || r.includes("opened a different"))
    return "The wrong page opened, so the photo was skipped.";
  if (r.includes("already has a captured") || r.includes("visually equivalent") || r.includes("already has a visually") || r.includes("representative screenshot"))
    return "This screen looks the same as an earlier photo, so it was skipped.";
  if (r.includes("too small to be reliable") || r.includes("too small or blank"))
    return "The photo was blank or too small, so it was skipped.";
  if (r.includes("error or inaccessible") || r.includes("inaccessible wordpress"))
    return "The page showed an error.";
  if (r.includes("appears to still be loading")) return "The screen was still loading.";
  if (r.includes("no useful visible controls") || r.includes("no clear buttons") || r.includes("no useful visible") || r.includes("beginner guide"))
    return "No clear buttons or headings were visible.";
  if (r.includes("below the required threshold") || r.includes("visual score") || r.includes("not clear enough"))
    return "The photo was not clear enough to use.";
  if (r.includes("annotation") || r.includes("zero boxes") || r.includes("no boxes drawn") || r.includes("no canvas target") || r.includes("no target resolved"))
    return "The highlight box could not be placed on the screen.";
  if (r.includes("hover target") || r.includes("target missing") || r.includes("not found in dom") || r.includes("could not be found"))
    return "The button to highlight could not be found on the page.";
  if (r.includes("still loading and did not provide") || r.includes("did not provide useful"))
    return "The page was still loading.";
  // Fallback: clean the raw text so at least it reads as one plain sentence.
  const cleaned = (rawReason || "").replace(/\s+/g, " ").trim().replace(/[_\-]+/g, " ");
  if (!cleaned) return "We could not take a photo for this step.";
  const sentence = cleaned.endsWith(".") ? cleaned : `${cleaned}.`;
  return sentence.length <= 200 ? sentence : `${sentence.slice(0, 197)}...`;
}


function synthesizeBeginnerGuidebook(
  _plan: AutomationPlan,
  executedSteps: ExecutedStep[],
  context: SiteDiscoveryContext,
  blueprint: typeof ARCHETYPE_BLUEPRINTS[keyof typeof ARCHETYPE_BLUEPRINTS],
  understanding?: SiteSystemUnderstanding,
): GuidebookOutput {
  const domain = new URL(context.siteUrl).hostname.replace(/^www\./i, "");
  const cleanUrl = context.siteUrl.replace(/\/+$/, "");
  const compStr = (context.detectedComponents || []).join(" ").toLowerCase();
  const menuStr = (context.adminMenus || []).map((m) => `${m.title} ${m.url}`).join(" ").toLowerCase();
  const guideSteps = selectGuideSteps(executedSteps);
  const usedStepIds = new Set<string>();
  const exampleFileStem = domain.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "website";
  const businessType = understanding?.businessType || blueprint.description || "WordPress website";
  const contentAreas = understanding?.contentModel?.length
    ? understanding.contentModel.slice(0, 5).map((model) => model.managementArea).join(", ")
    : "pages, media, posts, forms, and website records";

  let formPluginName = "Forms";
  let formPath = "Forms -> Entries";
  if (compStr.includes("metform") || menuStr.includes("metform")) {
    formPluginName = "MetForm";
    formPath = "MetForm -> Entries";
  } else if (compStr.includes("wpforms") || menuStr.includes("wpforms")) {
    formPluginName = "WPForms";
    formPath = "WPForms -> Entries";
  } else if (compStr.includes("flamingo") || menuStr.includes("flamingo") || compStr.includes("contact-form-7")) {
    formPluginName = "Flamingo";
    formPath = "Flamingo -> Inbound Messages";
  } else if (compStr.includes("fluent") || menuStr.includes("fluent")) {
    formPluginName = "Fluent Forms";
    formPath = "Fluent Forms -> Entries";
  }

  let seoPluginName = "SEO tool";
  if (compStr.includes("yoast") || menuStr.includes("yoast")) seoPluginName = "Yoast SEO";
  else if (compStr.includes("rank") || menuStr.includes("rank")) seoPluginName = "Rank Math";
  else if (compStr.includes("aioseo") || compStr.includes("all in one seo")) seoPluginName = "All in One SEO";

  let cachePluginName = "cache tool";
  if (compStr.includes("rocket") || menuStr.includes("rocket")) cachePluginName = "WP Rocket";
  else if (compStr.includes("litespeed") || menuStr.includes("litespeed")) cachePluginName = "LiteSpeed Cache";
  else if (compStr.includes("w3") || menuStr.includes("w3tc")) cachePluginName = "W3 Total Cache";

  const assignedStepIds = new Set<string>();
  const describeStep = (s: ExecutedStep): string =>
    `${s.step.id} (${s.step.sectionTitle} #${s.step.stepNumber} ${s.step.title})`;
  const takeStep = (pattern: RegExp, exclude?: RegExp, scope: "full" | "identity" = "full"): ExecutedStep | undefined => {
    const step = findGuideStep(guideSteps, assignedStepIds, pattern, exclude, scope);
    if (step) {
      assignedStepIds.add(step.step.id);
      return step;
    }
    const stolen = guideSteps.find((s) => {
      if (!assignedStepIds.has(s.step.id)) return false;
      try {
        return findGuideStep([s], new Set<string>(), pattern, exclude, scope) !== undefined;
      } catch {
        return false;
      }
    });
    if (stolen) {
      process.stdout.write(`[synthesis] slot ${pattern} empty: ${describeStep(stolen)} already claimed by another slot\n`);
    } else {
      process.stdout.write(`[synthesis] slot ${pattern} empty: no matching executed step\n`);
    }
    return undefined;
  };

  const stepLogin = takeStep(/login|wp-login/i);
  // Section-owned matching (lib/sections): each figure slot is filled only by
  // steps owned by its section module — a Posts step can never win Figure 2.
  // A wrong step here is what once rendered Add New Post/Page badges under a
  // Control Room caption.
  const takeSectionStep = (match: (step: PlanStep) => boolean, slot: string): ExecutedStep | undefined => {
    const step = findSectionExecuted(guideSteps, assignedStepIds, match);
    if (step) {
      assignedStepIds.add(step.step.id);
      process.stdout.write(`[synthesis] section slot "${slot}" took ${describeStep(step)}\n`);
      return step;
    }
    const stolen = guideSteps.find((s) => assignedStepIds.has(s.step.id) && match(s.step));
    if (stolen) {
      process.stdout.write(`[synthesis] section slot "${slot}" empty: ${describeStep(stolen)} already claimed by another slot\n`);
    } else {
      process.stdout.write(`[synthesis] section slot "${slot}" empty: no matching executed step\n`);
    }
    return undefined;
  };
  const stepDashboard = takeSectionStep((s) => section2.ownsPlanStep(s), "dashboard");
  // Take the top-bar Elementor shortcut first so the broader
  // frontend pattern below cannot steal it, and vice versa.
  const stepTopBarElementor = takeSectionStep(frontendEntryMatchers.isTopBarElementor, "topbar-elementor");
  // NOTE: no bare "view site" token — the cache step's "View Live Site" label
  // would otherwise be mistaken for the Visit Site shortcut.
  const stepFrontend = takeSectionStep(frontendEntryMatchers.isVisitSite, "visit-site");
  // Clean homepage arrival shot (no hover): taken after the Visit Site step so
  // the click path reads picture-by-picture.
  const stepArrival = takeSectionStep(frontendEntryMatchers.isArrival, "arrival");
  // Section-owned takes, claimed early in section3 scope so the broad
  // stepPages/stepPosts patterns below cannot steal them (a stolen step
  // renders as "Screenshot missing" with zero findings).
  const stepEntryMethodB = guidebookSectionScope() === "section3" || guidebookSectionScope() === "entry"
    ? takeSectionStep(isEntryMethodB, "entry-method-b")
    : undefined;
  const scopeForTakes = guidebookSectionScope();
  const el1Claimed = scopeForTakes === "section3" || scopeForTakes === "elementor1"
    ? guideSteps.filter((s) => !assignedStepIds.has(s.step.id) && isEl1Step(s.step))
    : [];
  el1Claimed.forEach((s) => assignedStepIds.add(s.step.id));
  const el10Claimed = scopeForTakes === "elementor-widgets"
    ? guideSteps.filter((s) => !assignedStepIds.has(s.step.id) && isEl10Step(s.step))
    : [];
  el10Claimed.forEach((s) => assignedStepIds.add(s.step.id));
  const el11Claimed = scopeForTakes === "elementor-responsive"
    ? guideSteps.filter((s) => !assignedStepIds.has(s.step.id) && isEl11Step(s.step))
    : [];
  el11Claimed.forEach((s) => assignedStepIds.add(s.step.id));
  // In tasks scope, claim section-owned steps up front so no generic
  // take below can steal them (a stolen step renders as "Screenshot missing"
  // with zero findings — e.g. stepElementorNavigator claimed el2 steps via
  // "Structure … tree" in their instructions). el2 always; el3–el9 only when
  // ELEMENTOR_TASKS_EXTRA=1.
  const taskMatchers = elementorTasksExtra() ? TASK_MATCHERS : [isEl2Step];
  const taskClaimed: ExecutedStep[] =
    scopeForTakes === "elementor-tasks"
      ? guideSteps.filter((s) => {
          if (assignedStepIds.has(s.step.id)) return false;
          const owned = taskMatchers.some((m) => m(s.step));
          if (owned) assignedStepIds.add(s.step.id);
          return owned;
        })
      : [];
  const stepMedia = takeStep(/upload\.php|media library/i);
  const stepPages = takeStep(/edit\.php\?post_type=page|all pages|pages list|pages directory|manage pages|pages management/i, /edit with elementor row|row shortcut|live public website/i);
  const stepPageEditor = takeStep(/post-new\.php\?post_type=page|page editor|page document|edit page/i);
  const stepElementorAnatomy = takeStep(/elementor.*canvas|elementor.*anatomy|elementor.*workspace|full visual workspace/i);
  const stepElementorWidgets = takeStep(/widget library|element.*search|elements search|panel tabs|widget grid/i);
  const stepElementorInspector = takeStep(/elementor.*inspector|content.*style.*advanced|widget inspector/i);
  const stepElementorNavigator = takeStep(/elementor.*navigator|structure.*tree|section navigator|structure & section/i);
  const stepElementorResponsive = takeStep(/elementor.*responsive|mobile.*breakpoint|responsive mode|responsive preview/i);
  const stepElementorTemplates = takeStep(/theme builder|global templates|elementor_library/i);
  const stepPosts = takeStep(/edit\.php($|\?)|posts|articles|news/i, /edit with elementor row|row shortcut|live public website|post_type=page/i);
  const stepProducts = takeStep(/post_type=product|woocommerce product/i);
  const stepCpt = takeStep(/post_type=(?!page|product|elementor_library)[a-z0-9_-]+|custom post|listing|catalog/i);
  const stepForms = takeStep(/entries|submissions|inquiries|metform|wpforms|flamingo/i);
  const stepMenus = takeStep(/nav-menus|menus/i);
  const stepSeo = takeStep(/seo|wpseo|rank_math|aioseo/i);
  const stepCache = takeStep(/cache|purge/i);
  // Generic frontend screenshot reused for 6.2 only when the dedicated top-bar
  // Elementor shortcut evidence is missing. Excludes admin tooling so the
  // fallback is always a genuine public-website view (admin bar visible).
  const stepLiveFallback = takeStep(
    /homepage|live site|public website|front-end|frontend|view site|visit site/i,
    /wp-login|dashboard|upload|edit\.php|edit-tags|post-new|post\.php|nav-menus|entries|submissions|seo|cache|elementor|inspector|navigator|responsive|widget|theme builder/i,
  );

  let figureIndex = 1;
  const MISSING_SCREENSHOT_NOTE =
    `> ⚠️ **Screenshot missing:** We could not take a photo for this step. Follow the written steps above.\n\n`;
  // Specific missing-figure note: excluded steps carry their exact reason
  // (timeout, loading shell, visual rejection) — show it in simple English
  // so the guide names the failure in plain words, not log codes.
  const specificMissingNote = (step: ExecutedStep): string => {
    const reason =
      step.exclusionReason ||
      (step.visualReview && !step.visualReview.accepted ? step.visualReview.blockerReasons.join(" ") : "");
    if (!reason) return "";
    return (
      `> ⚠️ **Screenshot missing:** ${missingPhotoSimpleReason(reason)} ` +
      `Follow the written steps above.\n\n`
    );
  };
  const renderScreenshot = (step?: ExecutedStep, captionTitle?: string, figureLabel?: string): string => {
    const imgUrl = step?.screenshotUrl || step?.fullPageScreenshotUrl;
    if (!step || !imgUrl || usedStepIds.has(step.step.id)) {
      if (step && !imgUrl) {
        process.stdout.write(
          `[synthesis] missing figure: section "${step.step.sectionTitle}" step #${step.step.stepNumber} (${step.step.title}): no screenshot URL\n`,
        );
        const specific = specificMissingNote(step);
        if (specific) return specific;
      } else if (step) {
        process.stdout.write(
          `[synthesis] figure skipped (already rendered): ${describeStep(step)}\n`,
        );
      }
      return "";
    }
    usedStepIds.add(step.step.id);
    const currentFigNum = figureIndex++;
    const figTag = figureLabel || `${currentFigNum}`;
    const caption = `Figure ${figTag} — ${cleanGuideText(captionTitle || step.step.figureCaption || step.step.title)}`;

    let out = `\n![${caption}](${imgUrl})\n\n`;
    out += `*${caption}*\n\n`;
    return out;
  };

  const elementorStepsCount = (stepFrontend ? 1 : 0) + ((stepTopBarElementor || stepLiveFallback) ? 1 : 0) + (stepPages ? 1 : 0) + (stepPageEditor ? 1 : 0) + (stepElementorAnatomy ? 1 : 0) + (stepElementorWidgets ? 1 : 0) + (stepElementorInspector ? 1 : 0) + (stepElementorNavigator ? 1 : 0) + (stepElementorResponsive ? 1 : 0) + (stepElementorTemplates ? 1 : 0);
  const beginnerSections = [
    { title: "1. Welcome, Purpose & The 'DO NOT TOUCH' Red List Matrix", stepsCount: 1 },
    { title: "2. System Access & WordPress Control Room", stepsCount: stepLogin ? 1 : 0 },
    { title: "3. Elementor Visual Builder: What It Is & Two Entry Methods", stepsCount: (stepFrontend ? 1 : 0) + ((stepTopBarElementor || stepLiveFallback) ? 1 : 0) + (stepPages ? 1 : 0) },
    { title: "4. Anatomy of the Elementor Workspace", stepsCount: (stepElementorAnatomy ? 1 : 0) + (stepElementorWidgets ? 1 : 0) },
    { title: "5. Practical Editing: Text, Headings & Call-to-Action Buttons", stepsCount: stepElementorInspector ? 1 : 0 },
    { title: "6. Practical Editing: Images, Banners & Visual Media", stepsCount: stepMedia ? 1 : 0 },
    { title: "7. Structure & Navigator: Organizing Page Sections", stepsCount: stepElementorNavigator ? 1 : 0 },
    { title: "8. Responsive Design: Mobile (375px) & Tablet Verification", stepsCount: stepElementorResponsive ? 1 : 0 },
    { title: "9. Safe Recovery & Publishing: History, Undo & Update", stepsCount: 1 },
    { title: "10. Managing Standard Pages & Document Settings", stepsCount: (stepDashboard ? 1 : 0) + (stepPageEditor ? 1 : 0) },
    { title: "11. Media Library Management & Upload Best Practices", stepsCount: stepMedia ? 1 : 0 },
    { title: "12. Customer Inquiries & Dynamic Content Management", stepsCount: (stepForms ? 1 : 0) + (stepProducts ? 1 : 0) + (stepCpt ? 1 : 0) + (stepPosts ? 1 : 0) },
    { title: "13. Site Navigation & Menus", stepsCount: stepMenus ? 1 : 0 },
    { title: "14. The 3-Step Publishing Verification Routine & Cache Purge", stepsCount: stepCache ? 1 : 0 },
    { title: "15. Emergency Troubleshooting & Agency Support Contacts", stepsCount: 1 },
  ];

  let md = `# WEBSITE HANDBOOK\n`;
  md += `### Client Operations & Content Management Manual for ${domain}\n`;
  md += `**CONFIDENTIAL & PROPRIETARY**\n\n`;
  md += `This handbook is a step-by-step practical guide designed for content managers and website administrators with no technical background. It explains exact procedures for editing pages with Elementor, updating images, managing leads, and keeping your website content fresh and secure.\n\n`;
  md += `*Prepared by Shinjiru Technology Sdn. Bhd. Web Design & Engineering Division.*\n\n`;
  md += `---\n\n`;

  md += `## Table of Contents\n\n`;
  md += `**Part I — Getting Started & Safety**\n\n`;
  const tocScope = guidebookSectionScope();
  if (tocScope === "entry") {
    md += `- [3.1 Entry Method A: From the Live Website](#3-elementor-entry)\n`;
    md += `- [3.2 Entry Method B: From WordPress Backend](#3-entry-method-b)\n`;
  } else if (tocScope !== "elementor1" && tocScope !== "elementor-widgets" && tocScope !== "elementor-responsive") {
    md += `- [1. Welcome, Purpose & The "DO NOT TOUCH" Red List Matrix](#1-welcome)\n`;
  } else {
    md += `- [4. Elementor Editor Overview](#4-elementor-editor-overview)\n`;
  }
  // Section-by-section mode: TOC lists only built sections; the rest stays
  // commented out until each section is built and verified in turn.
  if (tocScope !== "welcome" && tocScope !== "entry" && tocScope !== "elementor-widgets" && tocScope !== "elementor-responsive") {
    md += `- [2. System Access & WordPress Control Room](#2-access)\n`;
  }
  if (tocScope === "section3") {
    md += `\n**Part II — Elementor Visual Builder Masterclass**\n\n`;
    md += `- [3.1 Entry Method A: From the Live Website](#3-elementor-entry)\n`;
    md += `- [3.2 Entry Method B: From WordPress Backend](#3-entry-method-b)\n`;
    md += `- [4. Elementor Editor Overview](#4-elementor-editor-overview)\n`;
  }
  if (tocScope === "elementor1") {
    md += `- [4. Elementor Editor Overview](#4-elementor-editor-overview)\n`;
  }
  if (tocScope === "elementor-widgets") {
    md += `- [5. Widget Panel (Left Sidebar)](#5-widget-panel-left-sidebar)\n`;
  }
  if (tocScope === "elementor-responsive") {
    md += `- [7. Responsive Mode Switcher](#7-responsive-mode-switcher)\n`;
  }
  if (tocScope === "elementor-tasks") {
    md += `\n**Elementor Editing Tasks**\n\n`;
    md += `- [6. Navigator Panel](#6-navigator-panel)\n`;
    if (elementorTasksExtra()) {
      md += `- [8. Edit Text Inline](#8-edit-text-inline)\n`;
      md += `- [9. Change Images](#9-change-images)\n`;
      md += `- [10. Update Buttons and Links](#10-update-buttons-and-links)\n`;
      md += `- [11. Add and Remove Sections](#11-add-and-remove-sections)\n`;
      md += `- [12. Duplicate a Section](#12-duplicate-a-section)\n`;
      md += `- [13. Save, Update, and Publish](#13-save-update-and-publish)\n`;
      md += `- [14. Revision History and Undo](#14-revision-history-and-undo)\n`;
    }
  }
  if (tocScope === "all") {
    md += `\n**Part II — Elementor Visual Builder Masterclass**\n\n`;
    md += `- [3. Elementor Visual Builder: Entry Methods](#3-elementor-entry)\n`;
    md += `- [4. Anatomy of the Elementor Workspace](#4-elementor-anatomy)\n`;
    md += `- [5. Practical Editing: Text, Headings & Buttons](#5-text-editing)\n`;
    md += `- [6. Practical Editing: Images, Banners & Media](#6-image-editing)\n`;
    md += `- [7. Structure & Navigator: Organizing Sections](#7-navigator)\n`;
    md += `- [8. Responsive Design: Mobile & Tablet Verification](#8-responsive)\n`;
    md += `- [9. Safe Recovery & Publishing: History, Undo & Update](#9-publishing)\n`;
    md += `\n**Part III — Content & Inquiry Management**\n\n`;
    md += `- [10. Managing Pages & Document Settings](#10-pages)\n`;
    md += `- [11. Media Library Management & Upload Best Practices](#11-media)\n`;
    md += `- [12. Customer Inquiries & Dynamic Content](#12-inquiries)\n`;
    md += `- [13. Site Navigation & Menus](#13-menus)\n`;
    md += `\n**Part IV — Publishing & Emergency Recovery**\n\n`;
    md += `- [14. Publishing Verification Routine & Cache Purge](#14-cache)\n`;
    md += `- [15. Emergency Troubleshooting & Agency Support Contacts](#15-support)
- [Appendix: Additional Step-by-Step Captures](#appendix-additional-step-by-step-captures)\n`;
  }
  md += `\n---\n\n`;

  // Elementor-overview-only mode: skip Sections 1–3 entirely.
  if (guidebookSectionScope() === "elementor1") {
    md += renderEditorOverview({
      domain,
      steps: el1Claimed,
      renderScreenshot,
      missingNote: MISSING_SCREENSHOT_NOTE,
    });
    return {
      title: `Website Operations Handbook for ${domain} — Section 4`,
      summary: `Section 4 only: Elementor editor overview for ${domain}.`,
      markdown: sanitizeGuidebookMarkdown(md),
      stepsCount: guideSteps.length,
      readTimeMinutes: Math.max(5, Math.ceil(md.split(/\s+/).length / 200)),
      archetype: blueprint.archetype,
      sections: [
        { title: "4. Elementor Editor Overview", stepsCount: el1Claimed.filter((s) => s.screenshotUrl || s.fullPageScreenshotUrl).length },
      ],
    };
  }

  // Widget-panel-only mode: render the panel tour, nothing else.
  if (guidebookSectionScope() === "elementor-widgets") {
    md += renderWidgetsPanel({
      domain,
      steps: el10Claimed,
      renderScreenshot,
      missingNote: MISSING_SCREENSHOT_NOTE,
    });
    return {
      title: `Website Operations Handbook for ${domain} — Widget Panel`,
      summary: `Widget panel only: tabs, Globals, search, grid for ${domain}.`,
      markdown: sanitizeGuidebookMarkdown(md),
      stepsCount: guideSteps.length,
      readTimeMinutes: Math.max(5, Math.ceil(md.split(/\s+/).length / 200)),
      archetype: blueprint.archetype,
      sections: [
        { title: "5. Widget Panel (Left Sidebar)", stepsCount: el10Claimed.filter((s) => s.screenshotUrl || s.fullPageScreenshotUrl).length },
      ],
    };
  }

  // Responsive-only mode: render the switcher tour, nothing else.
  if (guidebookSectionScope() === "elementor-responsive") {
    md += renderResponsiveSwitcher({
      domain,
      steps: el11Claimed,
      renderScreenshot,
      missingNote: MISSING_SCREENSHOT_NOTE,
    });
    return {
      title: `Website Operations Handbook for ${domain} — Responsive Switcher`,
      summary: `Responsive switcher only: device preview icons for ${domain}.`,
      markdown: sanitizeGuidebookMarkdown(md),
      stepsCount: guideSteps.length,
      readTimeMinutes: Math.max(5, Math.ceil(md.split(/\s+/).length / 200)),
      archetype: blueprint.archetype,
      sections: [
        { title: "7. Responsive Mode Switcher", stepsCount: el11Claimed.filter((s) => s.screenshotUrl || s.fullPageScreenshotUrl).length },
      ],
    };
  }

  // Editing-tasks-only mode: render el2–el9 sections, nothing else.
  if (guidebookSectionScope() === "elementor-tasks") {
    const ofType = (match: (step: PlanStep) => boolean): ExecutedStep[] =>
      taskClaimed.filter((s) => match(s.step));
    const renderTask = (
      title: string,
      steps: ExecutedStep[],
      render: (steps: ExecutedStep[]) => string,
    ): { title: string; stepsCount: number } => {
      md += render(steps);
      return {
        title,
        stepsCount: steps.filter((s) => s.screenshotUrl || s.fullPageScreenshotUrl).length,
      };
    };
    const rs = (s?: ExecutedStep, t?: string, f?: string) => renderScreenshot(s, t, f);
    const mn = MISSING_SCREENSHOT_NOTE;
    const extra = elementorTasksExtra();
    const summaries = [
      renderTask("6. Navigator Panel", ofType(isEl2Step), (steps) =>
        renderNavigatorSection({ domain, steps, renderScreenshot: rs, missingNote: mn })),
      ...(extra
        ? [
            renderTask("8. Edit Text Inline", ofType(isEl3Step), (steps) =>
              renderInlineTextSection({ domain, steps, renderScreenshot: rs, missingNote: mn })),
            renderTask("9. Change Images", ofType(isEl4Step), (steps) =>
              renderChangeImagesSection({ domain, steps, renderScreenshot: rs, missingNote: mn })),
            renderTask("10. Update Buttons and Links", ofType(isEl5Step), (steps) =>
              renderButtonsSection({ domain, steps, renderScreenshot: rs, missingNote: mn })),
            renderTask("11. Add and Remove Sections", ofType(isEl6Step), (steps) =>
              renderSectionsManage({ domain, steps, renderScreenshot: rs, missingNote: mn })),
            renderTask("12. Duplicate a Section", ofType(isEl7Step), (steps) =>
              renderDuplicateSection({ domain, steps, renderScreenshot: rs, missingNote: mn })),
            renderTask("13. Save, Update, and Publish", ofType(isEl8Step), (steps) =>
              renderSaveStatesSection({ domain, steps, renderScreenshot: rs, missingNote: mn })),
            renderTask("14. Revision History and Undo", ofType(isEl9Step), (steps) =>
              renderHistorySection({ domain, steps, renderScreenshot: rs, missingNote: mn })),
          ]
        : []),
    ];
    return {
      title: `Website Operations Handbook for ${domain} — Elementor Editing Tasks`,
      summary: elementorTasksExtra()
        ? `Task-based Elementor editing guide for ${domain}: navigator through history.`
        : `Task-based Elementor editing guide for ${domain}: structure navigator.`,
      markdown: sanitizeGuidebookMarkdown(md),
      stepsCount: guideSteps.length,
      readTimeMinutes: Math.max(5, Math.ceil(md.split(/\s+/).length / 200)),
      archetype: blueprint.archetype,
      sections: summaries,
    };
  }

  // Entry-only mode: section-3-entry.ts renders alone, nothing else.
  if (guidebookSectionScope() === "entry") {
    md += renderEntryMethodA({
      domain,
      stepEntryMethodA: stepFrontend,
      renderScreenshot,
      missingNote: MISSING_SCREENSHOT_NOTE,
    });
    const foundArrival = findArrivalElementorExecutedStep(guideSteps, assignedStepIds);
    if (foundArrival) assignedStepIds.add(foundArrival.step.id);
    md += renderArrivalElementor({
      stepArrivalElementor: foundArrival,
      renderScreenshot,
      missingNote: MISSING_SCREENSHOT_NOTE,
    });
    md += renderEntryMethodB({
      stepEntryMethodB,
      renderScreenshot,
      missingNote: MISSING_SCREENSHOT_NOTE,
    });
    return {
      title: `Website Operations Handbook for ${domain} — Entry Methods`,
      summary: `Entry methods only (section-3-entry.ts): visit site, live button, pages row for ${domain}.`,
      markdown: sanitizeGuidebookMarkdown(md),
      stepsCount: guideSteps.length,
      readTimeMinutes: Math.max(5, Math.ceil(md.split(/\s+/).length / 200)),
      archetype: blueprint.archetype,
      sections: [
        { title: "3.1 Entry Method A: From the Live Website", stepsCount: stepFrontend ? 1 : 0 },
        { title: "3.2 Entry Method B: From WordPress Backend", stepsCount: stepEntryMethodB ? 1 : 0 },
      ],
    };
  }

  // 1. Welcome & Safety — rendered by section-1, then section-2 continues.
  md += renderWelcomeSection({ domain, businessType, exampleFileStem });

  // Section-by-section mode: Section 1 ends here. Remaining sections stay
  // commented out until each is built and verified in turn.
  if (guidebookSectionScope() === "welcome") {
    return {
      title: `Website Operations Handbook for ${domain} — Section 1`,
      summary: `Section 1 only: welcome, purpose, DO NOT TOUCH red list, golden rules, and glossary for ${domain}.`,
      markdown: sanitizeGuidebookMarkdown(md),
      stepsCount: 0,
      readTimeMinutes: Math.max(5, Math.ceil(md.split(/\s+/).length / 200)),
      archetype: blueprint.archetype,
      sections: [
        { title: "1. Welcome, Purpose & The 'DO NOT TOUCH' Red List Matrix", stepsCount: 1 },
      ],
    };
  }

  // 2. System Access — rendered by section-2, continuous with section-1.
  md += renderControlRoomSection({ cleanUrl, stepLogin, stepDashboard, renderScreenshot });

  // Section-by-section mode: Sections 1 + 2 end here in section2 scope.
  if (guidebookSectionScope() === "section2") {
    return {
      title: `Website Operations Handbook for ${domain} — Sections 1–2`,
      summary: `Sections 1 + 2 only: welcome, login, and control room for ${domain}.`,
      markdown: sanitizeGuidebookMarkdown(md),
      stepsCount: guideSteps.length,
      readTimeMinutes: Math.max(5, Math.ceil(md.split(/\s+/).length / 200)),
      archetype: blueprint.archetype,
      sections: [
        { title: "1. Welcome, Purpose & The 'DO NOT TOUCH' Red List Matrix", stepsCount: 1 },
        { title: "2. System Access & WordPress Control Room", stepsCount: (stepLogin ? 1 : 0) + (stepDashboard ? 1 : 0) },
      ],
    };
  }

  // 3. Elementor Visual Builder — Entry Methods. Header + intro come from
  // renderEntryMethodA below (single source; no inline duplicate).
  // 3.1 Entry Method A — rendered by section-3, continuous with section-2.
  // Section 3.1 only in section3 scope; the rest of section 3 stays commented.
  // stepFrontend is already the visit-site step (same section-3 identity).
  md += renderEntryMethodA({
    domain,
    stepEntryMethodA: stepFrontend,
    renderScreenshot,
    missingNote: MISSING_SCREENSHOT_NOTE,
  });

  if (guidebookSectionScope() === "section3") {
    const found = findArrivalElementorExecutedStep(guideSteps, assignedStepIds);
    if (found) assignedStepIds.add(found.step.id);
    md += renderArrivalElementor({
      stepArrivalElementor: found,
      renderScreenshot,
      missingNote: MISSING_SCREENSHOT_NOTE,
    });
    md += renderEntryMethodB({
      stepEntryMethodB,
      renderScreenshot,
      missingNote: MISSING_SCREENSHOT_NOTE,
    });
    md += renderEditorOverview({
      domain,
      steps: el1Claimed,
      renderScreenshot,
      missingNote: MISSING_SCREENSHOT_NOTE,
    });
    return {
      title: `Website Operations Handbook for ${domain} — Sections 1–4`,
      summary: `Sections 1–4 only: welcome, login, control room, entry methods, and editor overview for ${domain}.`,
      markdown: sanitizeGuidebookMarkdown(md),
      stepsCount: guideSteps.length,
      readTimeMinutes: Math.max(5, Math.ceil(md.split(/\s+/).length / 200)),
      archetype: blueprint.archetype,
      sections: [
        { title: "1. Welcome, Purpose & The 'DO NOT TOUCH' Red List Matrix", stepsCount: 1 },
        { title: "2. System Access & WordPress Control Room", stepsCount: (stepLogin ? 1 : 0) + (stepDashboard ? 1 : 0) },
        { title: "3.1 Entry Method A: From the Live Website", stepsCount: stepFrontend ? 1 : 0 },
        { title: "3.2 Entry Method B: From WordPress Backend", stepsCount: stepEntryMethodB ? 1 : 0 },
        { title: "4. Elementor Editor Overview", stepsCount: el1Claimed.filter((s) => s.screenshotUrl || s.fullPageScreenshotUrl).length },
      ],
    };
  }

  let sec3Index = 2;

  // 3.1b Arrival check: clean homepage view right after clicking Visit Site
  md += `### 3.${sec3Index++} Arrival Check: Your Live Homepage as Visitors See It\n`;
  md += `After clicking **Visit Site**, your browser opens the public homepage. This is exactly what your visitors see. The black admin bar across the top proves you are logged in — from here you can jump straight into editing.\n\n`;
  md += `1. Check your homepage headline, banner photo, and menu links look correct.\n`;
  md += `2. Keep this tab open: every page you visit from here carries the editing toolbar.\n\n`;
  md += renderScreenshot(stepArrival, "Live Public Website Homepage Arrival") ||
    MISSING_SCREENSHOT_NOTE;

  // 3.2 Entry Method A Step 2: Edit with Elementor from live site
  md += `### 3.${sec3Index++} Entry Method A Step 2: Launching Elementor from the Top Admin Bar\n`;
  md += `Once viewing the live page you wish to modify:\n\n`;
  md += `1. Browse through your website to find the exact page you want to update (e.g. *Home*, *About Us*, or *Services*).\n`;
  md += `2. Look at the top black admin bar that stays visible across the top of your screen while logged in.\n`;
  md += `3. Click the **Edit with Elementor** button in the top toolbar.\n`;
  md += `4. Elementor will launch and load the visual drag-and-drop workspace in 2–3 seconds.\n\n`;
  md += renderScreenshot(stepTopBarElementor, "Live Public Website — Edit with Elementor Action Shortcut") ||
    renderScreenshot(stepLiveFallback, "Live Public Website — Top Admin Bar with Elementor Shortcut") ||
    MISSING_SCREENSHOT_NOTE;

  // 3.3 Entry Method B: from WordPress Backend — All Pages
  md += `### 3.${sec3Index++} Entry Method B: From WordPress Backend — Pages → All Pages\n`;
  md += `If you prefer managing pages from the backend dashboard:\n\n`;
  md += `1. In the dark left sidebar, click on **Pages ➔ All Pages**.\n`;
  md += `2. You will see a list of every page created on your website along with its published date and author.\n`;
  md += `3. Use the search bar in the top-right corner to locate your target page.\n`;
  md += `4. Hover your mouse over the page title and click **Edit with Elementor**.\n\n`;
  md += renderScreenshot(stepPages, "WordPress Pages Directory and Search Filters") || MISSING_SCREENSHOT_NOTE;

  // 4. Anatomy of the Elementor Workspace
  md += `## 4. Anatomy of the Elementor Workspace\n\n`;
  md += `### 4.1 The Four Core Zones\n`;
  md += `When Elementor completes loading, the workspace is arranged into four key operating areas:\n\n`;
  md += `- **Left Sidebar (Widget Library & Inspector)**: Contains all modular drag-and-drop blocks and styling controls.\n`;
  md += `- **Center Canvas**: The interactive live preview of your actual webpage.\n`;
  md += `- **Structure / Navigator (Right or Floating)**: An outline tree showing all sections, containers, and rows.\n`;
  md += `- **Bottom / Top Control Bar**: Contains Responsive Mode toggles, Revision History, and the green **Update / Publish** button.\n\n`;
  if (stepElementorAnatomy) {
    md += renderScreenshot(stepElementorAnatomy, "Elementor Full Visual Workspace & Live Canvas");
  } else {
    md += MISSING_SCREENSHOT_NOTE;
  }

  // 4.2 Widget Library
  md += `### 4.2 Widget Library & Drag-and-Drop Elements Search\n`;
  md += `The widget library contains modular design blocks:\n\n`;
  md += `1. Type the element name (e.g. *Heading*, *Text*, *Image*, *Button*, *Icon*) into the top search bar in the left panel.\n`;
  md += `2. Click and hold the widget icon, then drag it directly onto the desired section on the live canvas.\n`;
  md += `3. Release the mouse button to place the element.\n\n`;
  if (stepElementorWidgets) {
    md += renderScreenshot(stepElementorWidgets, "Elementor Widget Library & Search Controls");
  } else {
    md += MISSING_SCREENSHOT_NOTE;
  }

  // 5. Practical Editing: Text, Headings & Buttons
  md += `## 5. Practical Editing: Text, Headings & Call-to-Action Buttons\n\n`;
  md += `### 5.1 Widget Inspector Tabs: Content, Style & Advanced\n`;
  md += `When you click any element on the live canvas, the left panel switches to the 3-tab Inspector:\n\n`;
  md += `- **Content Tab**: Edit wording, headlines, replace uploaded photos, and insert button links.\n`;
  md += `- **Style Tab**: Change text alignment, font sizes, colors, and background styling without editing CSS code.\n`;
  md += `- **Advanced Tab**: Configure container padding, margins, entrance animations, and mobile device visibility.\n\n`;
  if (stepElementorInspector) {
    md += renderScreenshot(stepElementorInspector, "Elementor Widget Inspector and Styling Controls");
  } else {
    md += MISSING_SCREENSHOT_NOTE;
  }

  // 6. Practical Editing: Images, Banners & Visual Media (image dimensions + upload steps)
  md += `## 6. Practical Editing: Images, Banners & Visual Media\n\n`;
  md += `### 6.1 Correct Image Dimensions by Location\n`;
  md += `To keep your website sharp, professional, and fast-loading, prepare images according to these exact specifications before uploading:\n\n`;
  md += `| Image Purpose | Recommended Resolution | Aspect Ratio | Max File Size | Format |\n`;
  md += `| :--- | :--- | :--- | :--- | :--- |\n`;
  md += `| **Hero / Homepage Banners** | 1920 × 800 px | 24:10 / 16:9 | 250 KB | WebP / JPG |\n`;
  md += `| **Product / Catalog Photos** | 800 × 600 px | 4:3 | 200 KB | WebP / JPG |\n`;
  md += `| **Content & Blog Featured Images** | 1200 × 675 px | 16:9 | 180 KB | WebP / JPG |\n`;
  md += `| **Company & Brand Logos** | 400 × 120 px (transparent) | Variable | 80 KB | Transparent PNG / SVG |\n`;
  md += `| **PDF Brochures & Catalogs** | N/A | Document | 10 MB | Compressed PDF |\n\n`;
  if (stepMedia) {
    md += `### 6.2 Uploading & Managing Media Files\n`;
    md += renderScreenshot(stepMedia, "WordPress Media Library & File Upload Launcher") || MISSING_SCREENSHOT_NOTE;
  }

  // 7. Structure & Navigator
  md += `## 7. Structure & Navigator: Organizing Page Sections\n\n`;
  md += `### 7.1 Opening & Using the Structure/Navigator Panel\n`;
  md += `The Navigator panel provides an outline tree view of every container and widget on the page:\n\n`;
  md += `1. Click the **Structure / Navigator** icon in the toolbar to display the tree panel.\n`;
  md += `2. Click any row in the tree to select and focus that specific element on the live canvas.\n`;
  md += `3. Rearrange sections safely by dragging rows up or down in the tree view.\n`;
  md += `4. Right-click any section in the tree to duplicate or delete it safely.\n\n`;
  if (stepElementorNavigator) {
    md += renderScreenshot(stepElementorNavigator, "Elementor Structure & Section Hierarchy Navigator");
  } else {
    md += MISSING_SCREENSHOT_NOTE;
  }

  // 8. Responsive Design
  md += `## 8. Responsive Design: Mobile (375px) & Tablet Verification\n\n`;
  md += `### 8.1 Switching Responsive Mode in Elementor\n`;
  md += `Over 65% of web visitors browse on smartphones. Before publishing any page edits, always verify responsive rendering:\n\n`;
  md += `1. Click the **Responsive Mode** icon in the Elementor control bar.\n`;
  md += `2. Select **Mobile Portrait (375px)** or **Tablet (768px)** at the top bar to inspect line breaks, padding, and button centering.\n`;
  md += `3. Any typography or padding adjustments made while in Mobile Mode apply exclusively to mobile screens without altering the desktop layout.\n`;
  md += `4. Click the green **Update** button at the bottom left to save your changes live.\n\n`;
  if (stepElementorResponsive) {
    md += renderScreenshot(stepElementorResponsive, "Elementor Responsive Breakpoint Switcher & Mobile Verification");
  } else {
    md += MISSING_SCREENSHOT_NOTE;
  }

  // 8.2 Theme Builder & Global Templates
  md += `### 8.2 Theme Builder & Global Templates\n`;
  md += `Site-wide headers, footers, single post templates, and 404 error pages are centrally managed under **Templates ➔ Theme Builder**.\n\n`;
  if (stepElementorTemplates) {
    md += renderScreenshot(stepElementorTemplates, "Elementor Theme Builder & Global Templates");
  } else {
    md += MISSING_SCREENSHOT_NOTE;
  }
  md += `> [!WARNING]\n`;
  md += `> Modifications made to Theme Builder templates automatically propagate across every single page of the website. Never delete header or footer templates without agency supervision.\n\n`;

  // 9. Safe Recovery & Publishing
  md += `## 9. Safe Recovery & Publishing: History, Undo & Update\n\n`;
  md += `### 9.1 Revision History & Undo\n`;
  md += `1. Press **Ctrl+Z** (Windows) or **Cmd+Z** (Mac) inside Elementor to instantly undo your last action.\n`;
  md += `2. To revert to an earlier saved version, click the **Revision History** icon in the Elementor bottom toolbar.\n`;
  md += `3. Select a previous revision timestamp from the list to restore that version.\n\n`;
  md += `### 9.2 Draft vs. Published — Saving Without Going Live\n`;
  md += `1. If you are not ready to publish changes to the live site, click the arrow next to the **Update** button.\n`;
  md += `2. Select **Save as Draft** to save your work privately without making changes visible to visitors.\n`;
  md += `3. When you are ready, click the green **Update** button to publish live.\n\n`;

  // 10. Managing Standard Pages & Document Settings
  md += `## 10. Managing Standard Pages & Document Settings\n\n`;
  md += `### 10.1 Understanding the WordPress Control Room Layout\n`;
  md += `The control-room layout with its annotated screenshot is covered in Section 2 above — refer to that figure for the sidebar, toolbar, and canvas tour before continuing here.\n\n`;
  md += `### 10.2 Page Document Settings & Publishing Controls\n`;
  md += `To manage page-level attributes before or after visual design:\n\n`;
  md += `1. Access the page document properties panel.\n`;
  md += `2. **Page Title**: The internal name of the page.\n`;
  md += `3. **Featured Image**: The preview photo displayed when this page link is shared on social media or WhatsApp.\n`;
  md += `4. **Status**: Keep as *Draft* while editing; switch to *Published* when ready for the public.\n\n`;
  md += renderScreenshot(stepPageEditor, "Page Document Settings and Publishing Controls") || MISSING_SCREENSHOT_NOTE;

  // 11. Media Library Management & Upload Best Practices
  md += `## 11. Media Library Management & Upload Best Practices\n\n`;
  md += `### 11.1 Step-by-Step Media Upload Procedure\n`;
  md += `1. In the left navigation, click **Media → Library**.\n`;
  md += `2. Click the **Add New** button at the top of the page.\n`;
  md += `3. Drag files directly into the dashed upload area, or click **Select Files** to choose from your computer.\n`;
  md += `4. Once uploaded, click on the image to open the **Attachment Details** modal.\n`;
  md += `5. Enter a concise description in the **Alternative Text (Alt Text)** box (e.g. *"${exampleFileStem} company logo"*). This is required for Google SEO and accessibility compliance.\n\n`;

  // 12. Customer Inquiries & Dynamic Content
  md += `## 12. Customer Inquiries & Dynamic Content Management\n\n`;
  if (understanding?.commerceMode === "catalog_inquiry") {
    md += `> [!NOTE]\n`;
    md += `> **Catalog & Inquiry System**: Products on this website operate as an informative showcase catalog where visitors contact your sales team via WhatsApp, phone, or email inquiries rather than direct e-commerce checkout.\n\n`;
  }
  let sec12Index = 1;
  if (stepForms) md += `### 12.${sec12Index++} Reviewing Customer Inquiries in ${formPluginName}\n` + renderScreenshot(stepForms, "Customer Inquiries and Form Submissions List");
  if (stepProducts) md += `### 12.${sec12Index++} Product Catalog and Inventory Management\n` + renderScreenshot(stepProducts, "Product Catalog and Inventory Management");
  if (stepCpt) md += `### 12.${sec12Index++} Custom Content Records and Metadata Panel\n` + renderScreenshot(stepCpt, "Custom Content Records and Metadata Panel");
  if (stepPosts) md += `### 12.${sec12Index++} Adding a News Announcement & Blog Article\n` + renderScreenshot(stepPosts, "News Articles and Company Announcements Management");
  if (stepSeo) md += `### 12.${sec12Index++} Basic On-Page SEO in ${seoPluginName}\n` + renderScreenshot(stepSeo, "SEO Status and Meta Snippet Settings");

  // 13. Menus
  md += `## 13. Site Navigation & Menus\n\n`;
  let sec13Index = 1;
  if (stepMenus) md += `### 13.${sec13Index++} Managing Navigation Links & Dropdown Menus\n` + renderScreenshot(stepMenus, "WordPress Navigation Menus Editor");

  // 14. Cache
  md += `## 14. The 3-Step Publishing Verification Routine & Cache Purge\n\n`;
  let sec14Index = 1;
  if (stepCache) md += `### 14.${sec14Index++} The 3-Step Live Verification Routine & Cache Purge\n` + renderScreenshot(stepCache, "Cache Purge and Live Verification Controls");

  // 15. Troubleshooting & Support
  md += `## 15. Emergency Troubleshooting & Agency Support Contacts\n\n`;
  md += `| Issue Encountered | Root Cause | Instant Solution |\n`;
  md += `| :--- | :--- | :--- |\n`;
  md += `| **Updates not showing on live site** | Browser or server cache is holding old files. | Purge site cache using the top toolbar, then open the page in an Incognito window. |\n`;
  md += `| **Text layout or fonts look broken** | Extra formatting was copied from Microsoft Word or external web pages. | Highlight the text in the editor, click *Clear Formatting*, or re-paste using \`Ctrl+Shift+V\`. |\n`;
  md += `| **Accidentally deleted text or section** | Work-in-progress mistake before saving. | In Elementor, press \`Ctrl+Z\` (Undo) or click the *History* tab in the bottom-left panel to restore an earlier revision. |\n`;
  md += `| **Page displays a 404 Not Found error** | Page slug was changed or page was moved to Trash. | Open *Pages ➔ Trash* and click *Restore*, or check menu links in *Appearance ➔ Menus*. |\n`;
  md += `| **Uploaded image looks blurry or stretched** | Image resolution is too low or aspect ratio does not match template. | Refer to Section 6 Dimensions Matrix and upload a properly proportioned high-resolution image. |\n`;
  md += `| **White screen or fatal error** | Plugin conflict or severe PHP issue. | Stop editing immediately and contact Shinjiru Support. |\n\n`;

  md += `### Agency Support Contacts\n`;
  md += `If you require assistance, layout adjustments, new page templates, or plugin installations, please contact our technical support division:\n\n`;
  md += `**Shinjiru Technology Sdn. Bhd. (603640-V)**  \n`;
  md += `No. 19-2, Wisma Laxton, Jalan Desa, Taman Desa, Off Jalan Klang Lama, 58100 Kuala Lumpur, Malaysia.  \n`;
  md += `*(t)* +603-7987 1191 | *(e)* contactus@shinjiru.com.my | [shinjiru.com.my](https://www.shinjiru.com.my)\n\n`;
  md += `*Support Hours: Monday – Friday, 9:00 AM – 6:00 PM (MYT)*\n\n`;

  // Appendix: every captured screenshot not shown above, in click order.
  // Guarantees no workflow is ever described by text alone: if the scan
  // captured it, the guidebook shows it — 50+ figures are welcome.
  const leftoverSteps = guideSteps.filter(
    (step) => !usedStepIds.has(step.step.id) && (step.screenshotUrl || step.fullPageScreenshotUrl),
  );
  if (leftoverSteps.length > 0) {
    md += `## Appendix — Additional Step-by-Step Captures\n\n`;
    md += `Every screen captured during the scan is shown below in the order it was visited. Nothing in this handbook is described by text alone.\n\n`;
    leftoverSteps.forEach((step, idx) => {
      md += `### Capture ${idx + 1}: ${cleanGuideText(step.step.figureCaption || step.step.title)}\n\n`;
      md += `*Workflow: ${cleanGuideText(step.step.sectionTitle)} — ${cleanGuideText(step.step.instruction).slice(0, 220)}*\n\n`;
      md += renderScreenshot(step) || MISSING_SCREENSHOT_NOTE;
    });
  }
  const excludedCount = executedSteps.filter((step) => isWeakGuideEvidence(step)).length;
  const summary = `Client operations and content management guidebook for ${domain}. Features ${guideSteps.length} annotated step screenshots with zero promotional clutter.`;

  return {
    title: `Website Operations Handbook for ${domain}`,
    summary,
    markdown: sanitizeGuidebookMarkdown(md),
    stepsCount: guideSteps.length,
    readTimeMinutes: Math.max(15, Math.ceil(md.split(/\s+/).length / 200)),
    archetype: blueprint.archetype,
    sections: beginnerSections,
  };
}

export function synthesizeWithBlueprint(
  plan: AutomationPlan,
  executedSteps: ExecutedStep[],
  context: SiteDiscoveryContext,
  blueprint: typeof ARCHETYPE_BLUEPRINTS[keyof typeof ARCHETYPE_BLUEPRINTS],
  understanding?: SiteSystemUnderstanding,
): GuidebookOutput {
  if (process.env.GUIDEBOOK_LEGACY_TEMPLATE !== "1") {
    return synthesizeBeginnerGuidebook(plan, executedSteps, context, blueprint, understanding);
  }

  const domain = new URL(context.siteUrl).hostname.replace(/^www\./i, "");
  const cleanUrl = context.siteUrl.replace(/\/+$/, "");

  const compStr = (context.detectedComponents || []).join(" ").toLowerCase();
  const menuStr = (context.adminMenus || []).map((m) => `${m.title} ${m.url}`).join(" ").toLowerCase();
  const businessType = understanding?.businessType || blueprint.description || "WordPress business website";
  const contentAreas = understanding?.contentModel?.length
    ? understanding.contentModel
        .slice(0, 5)
        .map((model) => model.managementArea)
        .join(", ")
    : "pages, media, navigation, inquiries, and structured content records";
  const commerceDescription = understanding?.commerceMode === "catalog_inquiry"
    ? "catalog items and inquiry-driven product listings"
    : understanding?.commerceMode === "direct_checkout"
      ? "online products, cart, checkout, and order workflows"
      : "website content and administrative workflows";
  const exampleFileStem = domain.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "website";

  // Determine active form plugin
  let formPluginName = "Forms";
  let formPath = "admin dashboard";
  if (compStr.includes("metform") || menuStr.includes("metform")) {
    formPluginName = "MetForm";
    formPath = "MetForm -> Entries";
  } else if (compStr.includes("wpforms") || menuStr.includes("wpforms")) {
    formPluginName = "WPForms";
    formPath = "WPForms -> Entries";
  } else if (compStr.includes("flamingo") || menuStr.includes("flamingo") || compStr.includes("contact-form-7")) {
    formPluginName = "Contact Form (Flamingo)";
    formPath = "Flamingo -> Inbound Messages";
  } else if (compStr.includes("fluent") || menuStr.includes("fluent")) {
    formPluginName = "Fluent Forms";
    formPath = "Fluent Forms -> Entries";
  } else if (compStr.includes("gravity") || menuStr.includes("gravity")) {
    formPluginName = "Gravity Forms";
    formPath = "Forms -> Entries";
  } else if (compStr.includes("ninja") || menuStr.includes("ninja")) {
    formPluginName = "Ninja Forms";
    formPath = "Ninja Forms -> Submissions";
  }

  // Determine active SEO plugin
  let seoPluginName = "Search Engine Optimization";
  if (compStr.includes("yoast") || menuStr.includes("yoast")) seoPluginName = "Yoast SEO";
  else if (compStr.includes("rank") || menuStr.includes("rank")) seoPluginName = "Rank Math";
  else if (compStr.includes("all in one seo") || menuStr.includes("aioseo")) seoPluginName = "All in One SEO";

  // Determine active cache tool
  let cachePluginName = "WordPress Cache";
  if (compStr.includes("rocket") || menuStr.includes("rocket")) cachePluginName = "WP Rocket";
  else if (compStr.includes("litespeed") || menuStr.includes("litespeed")) cachePluginName = "LiteSpeed Cache";
  else if (compStr.includes("w3") || menuStr.includes("w3tc")) cachePluginName = "W3 Total Cache";
  else if (compStr.includes("sg") || menuStr.includes("siteground")) cachePluginName = "SiteGround Optimizer";

  // Dynamic sequential figure numbering and step tracking
  let figureIndex = 1;
  const embeddedStepIds = new Set<string>();

  const renderStepScreenshot = (step?: ExecutedStep, defaultTitle?: string): string => {
    if (!step || !step.screenshotUrl) {
      if (step) {
        const reason =
          step.exclusionReason ||
          (step.visualReview && !step.visualReview.accepted ? step.visualReview.blockerReasons.join(" ") : "");
        if (reason) {
          process.stdout.write(
            `[synthesis] (blueprint) figure skipped with reason: ${step.step.id} (${step.step.title}): ${reason}\n`,
          );
          return (
            `> ⚠️ **Screenshot missing:** ${missingPhotoSimpleReason(reason)} ` +
            `Follow the written steps above.\n\n`
          );
        }
        process.stdout.write(
          `[synthesis] (blueprint) figure skipped, no screenshot URL: ${step.step.id} (${step.step.title})\n`,
        );
      }
      return "";
    }
    embeddedStepIds.add(step.step.id);
    const currentFigNum = figureIndex++;

    const rawTitle = (defaultTitle || step.step.figureCaption || step.step.title)
      .replace(/^Figure\s+\d+\s*[—–-]\s*/i, "")
      .trim();

    const caption = `Figure ${currentFigNum} — ${rawTitle}`;
    let out = `\n![${caption}](${step.screenshotUrl})\n\n`;
    out += `*${caption}*\n\n`;
    if (step.step.calloutNote) {
      out += `*Key Note: ${step.step.calloutNote}*\n\n`;
    }
    return out;
  };

  const findStep = (pattern: RegExp): ExecutedStep | undefined => {
    return executedSteps.find(
      (s) => !embeddedStepIds.has(s.step.id) && (pattern.test(s.step.urlPath) || pattern.test(s.step.title) || pattern.test(s.step.sectionTitle) || pattern.test(s.currentUrl || "") || pattern.test((s.step.labels || []).join(" ")) || pattern.test(s.step.targetSelector || ""))
    );
  };

  const stepVisitSite = findStep(/visit site|site name.*admin bar|admin bar.*site name/i);
  const stepFrontend = findStep(/live public website|homepage|edit with elementor action shortcut/i);
  const stepLogin = findStep(/login|wp-login/i);
  const stepDashboard = findStep(/main wordpress dashboard overview|dashboard overview|control room layout|wordpress dashboard & navigation/i);
  const stepMediaGrid = findStep(/upload\.php.*grid|media library grid/i) || findStep(/upload\.php/i);
  const stepMediaUpload = findStep(/media-new\.php|upload area|alt text/i);
  const stepPagesList = findStep(/edit\.php\?post_type=page|pages directory|pages list/i);
  const stepPageEditor = findStep(/post-new\.php\?post_type=page|page document|page editor/i);
  const stepElementorAnatomy = findStep(/full visual workspace|canvas anatomy|elementor visual|elementor workspace/i);
  const stepElementorWidgets = findStep(/widget library|elements search|search widgets|panel tabs|widget grid/i);
  const stepElementorInspector = findStep(/content, style & advanced inspector|widget inspector|content tab/i);
  const stepElementorNavigator = findStep(/structure & section navigator|section hierarchy|structure tree|navigator/i);
  const stepElementorResponsive = findStep(/responsive mode & safe publishing|responsive breakpoint|mobile verification|responsive mode switcher|responsive preview/i);
  const stepElementorTemplates = findStep(/elementor_library|theme builder|global templates/i);
  const stepPosts = findStep(/edit\.php$|news|articles/i);
  const stepMenus = findStep(/nav-menus\.php|navigation menus/i);
  const stepFormEntries = findStep(/entries|submissions|inquiries/i);
  const stepFormConfig = findStep(/form field|notification settings|metform-menu/i);
  const stepSeo = findStep(/seo|wpseo|rank_math/i);
  const stepCache = findStep(/cache|purge/i);

  // Custom post type steps
  const cptSteps = executedSteps.filter((s) =>
    s.step.urlPath.includes("post_type=") &&
    !s.step.urlPath.includes("post_type=page") &&
    !s.step.urlPath.includes("post_type=product") &&
    !s.step.urlPath.includes("post_type=elementor_library")
  );

  let md = `# WEBSITE HANDBOOK\n`;
  md += `### Operational & Content Management Manual for ${domain}\n`;
  md += `**CONFIDENTIAL & PROPRIETARY**\n\n`;
  md += `*Prepared by Shinjiru Technology Sdn. Bhd.*  \n`;
  md += `*Scope: Complete Administrative, Content Architecture, Media & Publishing Standard Operating Procedures*\n\n`;

  md += `---\n\n`;

  md += `## Table of Contents\n\n`;
  md += `1. [Executive Overview & Support Contacts](#1-executive-overview--support-contacts)\n`;
  md += `2. [Website Architecture & System Intelligence](#2-website-architecture--system-intelligence)\n`;
  md += `3. [System Access, Security & Editorial Safe Rules](#3-system-access-security--editorial-safe-rules)\n`;
  md += `4. [WordPress Dashboard & Global Navigation Overview](#4-wordpress-dashboard--global-navigation-overview)\n`;
  md += `5. [Media Asset Management & Image Guidelines](#5-media-asset-management--image-guidelines)\n`;
  md += `6. [Core Content Architecture & Directory Management](#6-core-content-architecture--directory-management)\n`;
  md += `7. [Standard Pages & Visual Page Builder (Elementor)](#7-standard-pages--visual-page-builder-elementor)\n`;
  md += `8. [Company News, Articles & Announcements](#8-company-news-articles--announcements)\n`;
  md += `9. [Site Navigation & Header/Footer Menus](#9-site-navigation--headerfooter-menus)\n`;
  md += `10. [Customer Inquiries & Lead Management (${formPluginName})](#10-customer-inquiries--lead-management-${formPluginName.toLowerCase().replace(/[^a-z0-9]+/g, "-")})\n`;
  md += `11. [Search Engine Optimization (SEO) & Social Sharing](#11-search-engine-optimization-seo--social-sharing)\n`;
  md += `12. [Publishing Workflow, Cache Purging & Live Verification](#12-publishing-workflow-cache-purging--live-verification)\n`;
  md += `13. [Emergency Troubleshooting & Decision Matrix](#13-emergency-troubleshooting--decision-matrix)\n`;
  md += `14. [Final Quality Checklist & Sign-Off](#14-final-quality-checklist--sign-off)\n\n`;

  md += `---\n\n`;

  // 1. Executive Overview
  md += `## 1. Executive Overview & Support Contacts\n\n`;
  md += `This master operational manual provides a complete, step-by-step standard operating procedure for managing, updating, and maintaining the **${domain}** digital presence. It is specifically written for content managers, marketing officers, and administrative personnel to perform day-to-day site management independently, accurately, and safely.\n\n`;

  md += `### Target Audience & Operational Roles\n`;
  md += `- **Content Editors**: Responsible for updating marketing copy, replacing banner graphics, publishing company news, and updating partner directory listings.\n`;
  md += `- **Content / Catalog Managers**: Responsible for maintaining accurate records, specifications, PDF brochures, category assignments, and brand assets across ${contentAreas}.\n`;
  md += `- **Lead & Inquiries Administrators**: Responsible for reviewing inbound contact submissions, customer inquiries, and exporting lead data for sales follow-up.\n`;
  md += `- **Site Supervisors**: Overseeing overall publishing quality, SEO metadata compliance, and editorial sign-off.\n\n`;

  md += `### Emergency Agency Helpdesk & Support\n`;
  md += `For core architectural modifications, server configuration changes, custom plugin additions, or emergency restoration:\n\n`;
  md += `| Support Channel | Contact Details | Operating Hours |\n`;
  md += `| :--- | :--- | :--- |\n`;
  md += `| **Primary Technical Helpdesk** | \`contactus@shinjiru.com.my\` | 24/7 Monitoring |\n`;
  md += `| **Direct Phone Support** | \`+603-7987 1191\` | Mon – Fri (9:00 AM – 6:00 PM GMT+8) |\n`;
  md += `| **Agency Headquarters** | No. 19-2, Wisma Laxton, Jalan Desa, Taman Desa, Off Jalan Klang Lama, 58100 Kuala Lumpur, Malaysia. | Business Hours |\n\n`;

  // 2. Website Architecture
  md += `## 2. Website Architecture & System Intelligence\n\n`;
  md += `### Live Public Website Overview\n`;
  md += `The public website for **${domain}** serves as the central digital presence for this ${businessType.toLowerCase()}. It is engineered to present ${commerceDescription}, interactive inquiry paths, and responsive visual layouts optimized across desktop and mobile viewports.\n\n`;

  if (stepFrontend) {
    md += renderStepScreenshot(stepFrontend, "Live Public Website Homepage Architecture");
  }

  md += `### Complete Technical Stack & Infrastructure Inventory\n\n`;
  md += `| System Component | Technology / Platform | Purpose & Administrative Scope |\n`;
  md += `| :--- | :--- | :--- |\n`;
  md += `| **Content Management System** | WordPress Core | Central administrative engine for data storage, users, and content records. |\n`;
  md += `| **Visual Page Builder** | Elementor Visual Editor | Drag-and-drop page composition, responsive mobile controls, and styling. |\n`;
  md += `| **Structured Data Architecture** | Custom Post Types & Advanced Custom Fields | Dedicated database models for website-specific records, specifications, galleries, and catalog data. |\n`;
  md += `| **Forms & Inquiries Engine** | ${formPluginName} | Inbound inquiry capture, database storage, email routing, and CSV export. |\n`;
  md += `| **Search Engine Optimization** | ${seoPluginName} | Meta title, description, schema markup, and social share image generation. |\n`;
  md += `| **Caching & Acceleration** | ${cachePluginName} | Server-side HTML caching, asset minification, and global CDN delivery. |\n`;
  md += `| **Hosting & SSL Security** | Shinjiru Cloud Infrastructure | Enterprise Linux hosting, automated daily backups, and TLS 1.3 encryption. |\n\n`;

  // 3. System Access & Security
  md += `## 3. System Access, Security & Editorial Safe Rules\n\n`;
  md += `### Administrative Access Portal\n`;
  md += `- **Admin URL**: [\`${cleanUrl}/wp-admin/\`](${cleanUrl}/wp-admin/)\n`;
  md += `- **Access Protocol**: Enter your assigned administrative username and strong password. Ensure Two-Factor Authentication (2FA) is enabled if configured on your user profile.\n\n`;

  if (stepLogin) {
    md += renderStepScreenshot(stepLogin, "WordPress Administrator Login Gateway");
  }

  md += `### The "DO NOT TOUCH" Red List Matrix\n`;
  md += `> [!CAUTION]\n`;
  md += `> Modifying the following system areas can cause critical website failures, broken layout structures, or loss of search engine rankings. Content editors must **NEVER** alter these settings:\n\n`;

  md += `| Restricted System Area | Why It Is Prohibited | Who Manages It |\n`;
  md += `| :--- | :--- | :--- |\n`;
  md += `| **Plugins & Core Updates** | Updating plugins without staging tests can cause PHP fatal errors or theme incompatibilities. | Shinjiru Agency / IT |\n`;
  md += `| **Themes & Child Theme Code** | Core template PHP and CSS control global layouts and responsive breakpoints. | Shinjiru Agency |\n`;
  md += `| **ACF Field Group Definitions** | Altering field keys or deleting groups corrupts existing database records. | Shinjiru Agency |\n`;
  md += `| **Settings -> Permalinks** | Changing URL structures breaks all existing indexed Google links (404 errors). | Shinjiru Agency |\n`;
  md += `| **API Keys & Webhooks** | Controls third-party integrations, form routing, and security tokens. | System Administrator |\n`;
  md += `| **Database Direct Access** | Direct modifications in phpMyAdmin risk irreversible data corruption. | Server Administrator |\n\n`;

  md += `### 8 Golden Safe Editing Rules\n`;
  md += `1. **Always Preview Before Publishing**: Open the preview in a new tab to verify layout integrity on desktop, tablet, and mobile.\n`;
  md += `2. **Edit One Record at a Time**: Complete and publish or save drafts before opening multiple browser tabs to prevent overwrite collisions.\n`;
  md += `3. **Never Bulk Delete Core Content**: Never click *Empty Trash* or bulk delete pages without written agency authorization.\n`;
  md += `4. **Strict Image Dimension Compliance**: Always adhere to the recommended pixel dimensions and format requirements in Section 5.\n`;
  md += `5. **Clear Formatting When Pasting**: Use \`Ctrl + Shift + V\` (or \`Cmd + Shift + V\`) to paste plain text to prevent corrupting CSS styles.\n`;
  md += `6. **Leverage Revision History**: If a visual error occurs, use WordPress Revisions or Elementor History to rollback safely.\n`;
  md += `7. **Verify Responsive Layouts**: Always check Mobile Mode before hitting the green Update button in Elementor.\n`;
  md += `8. **Purge Cache After Publishing**: Always clear cache and test the live page in an Incognito / Private window.\n\n`;

  md += `---\n\n`;

  // 4. Dashboard
  md += `## 4. WordPress Dashboard & Global Navigation Overview\n\n`;
  md += `Upon successful authentication, the main WordPress Control Panel is displayed.\n\n`;
  md += `### Anatomy of the Navigation Interface\n`;
  md += `- **Left Navigation Sidebar**: Contains all administrative modules (Pages, Media, Custom Post Types, Forms, Menus, SEO).\n`;
  md += `- **Top Admin Bar**: Provides quick-action links to view the live site, create new content items, view pending comments, and purge website cache.\n`;
  md += `- **At a Glance Panel**: Displays current post counts, page totals, active WordPress version, and site health indicators.\n\n`;

  if (stepDashboard) {
    md += renderStepScreenshot(stepDashboard, "WordPress Admin Dashboard and Left Navigation");
  }

  md += `### Administrative Notices Protocol\n`;
  md += `- **Safe to Dismiss**: Promotional notices (e.g. plugin rating requests, feature announcements) can be dismissed by clicking the top-right **(X)** icon.\n`;
  md += `- **System Error Banners**: Red warning banners indicating PHP update notices, database updates, or security alerts should be reported directly to Shinjiru Helpdesk.\n\n`;

  // 5. Media Management
  md += `## 5. Media Asset Management & Image Guidelines\n\n`;
  md += `High-resolution, properly optimized imagery is critical for maintaining professional presentation and fast load speeds (< 2.0s).\n\n`;

  md += `### Recommended Image Dimensions Matrix\n\n`;
  md += `| Website Location | Recommended Dimensions | Aspect Ratio | Format & Maximum File Size |\n`;
  md += `| :--- | :--- | :--- | :--- |\n`;
  md += `| **Hero / Header Banners (Desktop)** | \`1920 × 650 px\` | 16:5.4 Wide | WebP / JPG, max **250 KB** (Keep text in center 1200px safe zone) |\n`;
  md += `| **Hero / Header Banners (Mobile)** | \`768 × 800 px\` | ~1:1 Square | WebP / JPG, max **150 KB** |\n`;
  md += `| **Company & Partner Logos** | \`400 × 400 px\` | 1:1 Square | Transparent PNG or WebP, max **100 KB** |\n`;
  md += `| **Directory & Product Thumbnails** | \`800 × 500 px\` | 16:10 Standard | WebP / JPG, max **180 KB** |\n`;
  md += `| **Article / News Featured Images** | \`1200 × 675 px\` | 16:9 Landscape | WebP / JPG, max **200 KB** |\n`;
  md += `| **Content Body Images** | Max \`1200 px\` width | Flexible | WebP / JPG, max **150 KB** |\n`;
  md += `| **Downloadable PDF Brochures** | Standard A4 / US Letter | N/A | Vector PDF (Flattened), max **5.0 MB** |\n\n`;

  md += `### Semantic File Naming Conventions\n`;
  md += `- **Correct Format**: Use descriptive lowercase letters separated by hyphens (e.g. \`${exampleFileStem}-homepage-banner.jpg\`, \`${exampleFileStem}-product-brochure.pdf\`).\n`;
  md += `- **Incorrect Format**: Avoid spaces, uppercase letters, or generic camera names (e.g. \`IMG_9021.JPG\`, \`banner final NEW (1).png\`).\n\n`;

  md += `### Step-by-Step Media Upload Procedure\n`;
  md += `1. In the left navigation, click **Media → Library**.\n`;
  md += `2. Click the **Add Media File** button at the top of the page.\n`;
  md += `3. Drag files directly into the dashed upload area, or click **Select Files** to choose from your computer.\n`;
  md += `4. Once uploaded, click on the image to open the **Attachment Details** modal.\n`;
  md += `5. Enter a concise description in the **Alternative Text (Alt Text)** box (e.g. *"${exampleFileStem} company logo"*). This is required for Google SEO and accessibility compliance.\n\n`;

  if (stepMediaGrid) {
    md += renderStepScreenshot(stepMediaGrid, "Media Library Grid and Asset Search Controls");
  }
  if (stepMediaUpload) {
    md += renderStepScreenshot(stepMediaUpload, "Media Upload Area and File Details Management");
  }

  md += `---\n\n`;

  // 6. Custom Post Types
  md += `## 6. Core Content Architecture & Directory Management\n\n`;
  md += `Your website utilizes custom post types to maintain structured, searchable business records such as ${contentAreas}.\n\n`;

  if (cptSteps.length > 0) {
    cptSteps.forEach((st, idx) => {
      md += `### 6.${idx + 1} ${st.step.title}\n\n`;
      md += `> **Standard Procedure**: ${st.step.instruction}\n\n`;
      md += renderStepScreenshot(st, st.step.figureCaption);
    });
  } else {
    md += `### 6.1 Managing Directory & Catalog Records\n\n`;
    md += `1. **Accessing Records**: Click on the custom post type in the left menu (e.g. **Products** or **Partners**).\n`;
    md += `2. **Adding a New Record**: Click **Add New** at the top.\n`;
    md += `3. **Title & Summary**: Enter the official title and a concise summary paragraph.\n`;
    md += `4. **Custom Fields (ACF)**: Complete all structured fields such as model specifications, PDF brochure uploads, and external partner links.\n`;
    md += `5. **Category & Featured Image**: Check the relevant Brand/Category in the right sidebar and set the Featured Image.\n`;
    md += `6. **Publishing**: Click the blue **Publish** button to make the item live.\n\n`;
  }

  // 7. Pages & Elementor Picture-by-Picture
  md += `## 7. Standard Pages & Visual Page Builder (Elementor)\n\n`;
  md += `Standard pages such as Home, About Us, Services, Catalog overviews, Contact/Inquiry landing pages, and Corporate policies are constructed using the **Elementor Visual Drag-and-Drop Page Builder**. Elementor allows visual editing with pixel-perfect responsive controls across desktop, tablet, and mobile devices.\n\n`;

  md += `### 7.1 Pages Directory & Launching Elementor\n`;
  md += `1. Go to **Pages → All Pages** in the left WordPress navigation menu.\n`;
  md += `2. Locate the target page you wish to modify using the search bar or category filter.\n`;
  md += `3. Hover over the page title and click **Edit with Elementor** to launch the visual design interface.\n\n`;

  if (stepPagesList) {
    md += renderStepScreenshot(stepPagesList, "WordPress Pages Directory and Search Controls");
  }
  if (stepPageEditor) {
    md += renderStepScreenshot(stepPageEditor, "Page Document Settings and Publishing Controls");
  }

  md += `### 7.2 Full Visual Workspace Anatomy\n`;
  md += `When Elementor completes loading, the workspace is arranged into four key operating areas:\n`;
  md += `- **Left Panel (Widget Library & Inspector)**: Modular blocks and setting tabs.\n`;
  md += `- **Center Canvas**: Interactive, real-time live preview of the page.\n`;
  md += `- **Structure / Navigator**: Floating tree hierarchy of sections, columns, and elements.\n`;
  md += `- **Bottom / Top Control Bar**: Responsive Mode toggles, Revision History, Settings, and Update button.\n\n`;

  if (stepElementorAnatomy) {
    md += renderStepScreenshot(stepElementorAnatomy, "Elementor Full Visual Workspace & Live Canvas");
  }

  md += `### 7.3 Widget Library & Drag-and-Drop Elements\n`;
  md += `The widget library contains over 50+ modular components designed for corporate layouts:\n`;
  md += `- **Basic Widgets**: Heading, Text Editor, Image, Video, Button, Divider, Spacer, Google Maps, Icon.\n`;
  md += `- **Pro / Advanced Elements**: Animated Headlines, Price Lists, Testimonials, Form Embeds, Call to Action Cards.\n`;
  md += `- **Adding Widgets**: Type the element name into the search bar, click and drag it directly onto any section on the canvas.\n\n`;

  if (stepElementorWidgets) {
    md += renderStepScreenshot(stepElementorWidgets, "Elementor Widget Library & Search Controls");
  }

  md += `### 7.4 Content, Style & Advanced Inspector\n`;
  md += `When you click any element on the canvas, the left sidebar displays three configuration tabs:\n`;
  md += `- **Content Tab**: Edit headline wording, body paragraphs, upload replacement photos, and set button destination URLs.\n`;
  md += `- **Style Tab**: Inspect typography sizes, text alignment, and brand colors without modifying CSS files.\n`;
  md += `- **Advanced Tab**: Adjust container padding, margins, z-index, motion entrance animations, and responsive visibility.\n\n`;

  if (stepElementorInspector) {
    md += renderStepScreenshot(stepElementorInspector, "Elementor Widget Inspector and Styling Controls");
  }

  md += `### 7.5 Structure / Navigator Hierarchy\n`;
  md += `The Navigator panel provides an outline tree view of all sections, containers, and columns:\n`;
  md += `1. Click the **Structure / Navigator** icon in the toolbar to display the tree panel.\n`;
  md += `2. Click any row in the tree to immediately highlight and select that element on the canvas.\n`;
  md += `3. Reorder sections safely by dragging rows up or down in the tree view.\n`;
  md += `4. Right-click any section in the tree to duplicate or delete it safely.\n\n`;

  if (stepElementorNavigator) {
    md += renderStepScreenshot(stepElementorNavigator, "Elementor Structure & Section Hierarchy Navigator");
  }

  md += `### 7.6 Responsive Mode Switcher & Mobile Verification\n`;
  md += `Over 65% of web visitors browse on mobile smartphones. Before publishing any page edits, always verify responsive rendering:\n`;
  md += `1. Click the **Responsive Mode** icon in the Elementor control bar.\n`;
  md += `2. Select **Mobile Portrait (375px)** or **Tablet (768px)** at the top bar to inspect line breaks, padding, and button centering.\n`;
  md += `3. Any typography or padding adjustments made while in Mobile Mode apply exclusively to mobile screens without altering the desktop layout.\n`;
  md += `4. Click the green **Update** button at the bottom left to save your changes live.\n\n`;

  if (stepElementorResponsive) {
    md += renderStepScreenshot(stepElementorResponsive, "Elementor Responsive Breakpoint Switcher & Mobile Verification");
  }

  md += `### 7.7 Revision History & Safe Rollback\n`;
  md += `If an accidental deletion or layout formatting mistake occurs:\n`;
  md += `1. Click the **History** icon (clock icon) in the bottom toolbar.\n`;
  md += `2. Under the **Actions** tab, step back through individual editing actions performed in the current session.\n`;
  md += `3. Under the **Revisions** tab, click on an earlier published timestamp to restore the page to its previous working state.\n`;
  md += `4. Click **Apply** and then **Update**.\n\n`;

  if (stepElementorTemplates) {
    md += `### 7.8 Theme Builder & Global Templates\n`;
    md += `Site-wide headers, footers, single post templates, and 404 error pages are centrally managed under **Templates → Theme Builder**.\n\n`;
    md += renderStepScreenshot(stepElementorTemplates, "Elementor Theme Builder & Global Templates");
    md += `> [!WARNING]\n`;
    md += `> Modifications made to Theme Builder templates automatically propagate across every single page of the website. Never delete header or footer templates without agency supervision.\n\n`;
  }

  md += `---\n\n`;

  // 8. News & Posts
  md += `## 8. Company News, Articles & Announcements\n\n`;
  md += `Publishing regular corporate updates, press releases, and industry news enhances customer trust and organic search visibility.\n\n`;

  md += `### Step-by-Step Article Publishing Procedure\n`;
  md += `1. Navigate to **Posts → All Posts** in the left menu.\n`;
  md += `2. Click **Add New Post**.\n`;
  md += `3. **Enter Post Title**: Write a clear, engaging headline.\n`;
  md += `4. **Main Content**: Compose your article paragraphs, inserting images or quotes where appropriate.\n`;
  md += `5. **Assign Category**: In the right sidebar under *Categories*, check the appropriate topic (e.g. *Press Release*, *Corporate News*).\n`;
  md += `6. **Set Featured Image**: Upload a high-quality 16:9 landscape image (1200 × 675 px).\n`;
  md += `7. **Publish**: Click the blue **Publish** button.\n\n`;

  if (stepPosts) {
    md += renderStepScreenshot(stepPosts, "News Articles & Announcements Management Screen");
  }

  // 9. Menus
  md += `## 9. Site Navigation & Header/Footer Menus\n\n`;
  md += `To manage your website's header navigation bar and footer quick links:\n\n`;

  md += `### Step-by-Step Menu Modification Workflow\n`;
  md += `1. In the left navigation, go to **Appearance → Menus**.\n`;
  md += `2. At the top, select the menu you wish to edit (e.g. **Main Menu (Primary Navigation)**) from the dropdown and click **Select**.\n`;
  md += `3. **To Add New Menu Items**:\n`;
  md += `   - On the left panel under *Pages*, check the box next to your desired page -> click **Add to Menu**.\n`;
  md += `   - Under *Custom Links*, enter an external URL and Link Text -> click **Add to Menu**.\n`;
  md += `4. **To Reorder & Create Dropdowns**:\n`;
  md += `   - Drag and drop menu items vertically to change their order.\n`;
  md += `   - Drag an item slightly to the right (indent) to make it a child sub-menu item under a parent heading.\n`;
  md += `5. **To Remove a Menu Item**:\n`;
  md += `   - Click the small dropdown arrow on the right of the menu item card -> click **Remove**.\n`;
  md += `6. Click the blue **Save Menu** button at the top-right or bottom-right to apply changes live.\n\n`;

  if (stepMenus) {
    md += renderStepScreenshot(stepMenus, "WordPress Navigation Menus Editor & Dropdown Hierarchy");
  }

  md += `---\n\n`;

  // 10. Forms
  md += `## 10. Customer Inquiries & Lead Management (${formPluginName})\n\n`;
  md += `Your website captures customer inquiries, quote requests, and partner applications securely through ${formPluginName}.\n\n`;

  md += `### 10.1 Reviewing Inbound Submissions\n`;
  md += `1. Go to **${formPath}** in the left admin menu.\n`;
  md += `2. The submissions table displays customer name, email address, contact number, inquiry date, and message content.\n`;
  md += `3. Click on any record to view the complete submission details.\n\n`;

  if (stepFormEntries) {
    md += renderStepScreenshot(stepFormEntries, "Customer Inquiries & Form Submissions Table");
  }

  md += `### 10.2 Exporting Inquiries to Spreadsheet (CSV)\n`;
  md += `1. Navigate to the entries table in **${formPluginName}**.\n`;
  md += `2. Filter by date range or form name if needed.\n`;
  md += `3. Click the **Export CSV / Download** button.\n`;
  md += `4. Open the generated file in Microsoft Excel or Google Sheets for CRM import and sales follow-up.\n\n`;

  if (stepFormConfig) {
    md += `### 10.3 Form Notification & Email Routing Configuration\n`;
    md += `1. Open the form builder under **${formPluginName} → Forms**.\n`;
    md += `2. Select **Settings → Notification Email**.\n`;
    md += `3. Ensure the designated staff email addresses are entered into the *Recipient Email* field.\n`;
    md += `4. Save settings and test by submitting a test inquiry on the live public contact page.\n\n`;
    md += renderStepScreenshot(stepFormConfig, "Form Builder & Email Notification Settings");
  }

  // 11. SEO
  md += `## 11. Search Engine Optimization (SEO) & Social Sharing\n\n`;
  md += `Proper SEO metadata ensures your website ranks highly on Google search results and displays professional preview cards when shared on WhatsApp, LinkedIn, and Facebook.\n\n`;

  md += `### Recommended On-Page SEO Best Practices\n`;
  md += `1. **Focus Keyphrase**: Assign one primary keyword per page (e.g. a business-specific search phrase for the page topic and location).\n`;
  md += `2. **SEO Meta Title**: Keep within **50–60 characters**. Recommended formula: \`[Page Topic] | ${domain}\`.\n`;
  md += `3. **Meta Description**: Write an engaging summary between **150–160 characters** that includes a clear call to action relevant to the page, such as requesting information, booking a test ride, downloading a brochure, or contacting the team.\n`;
  md += `4. **Social Sharing Image (OpenGraph)**: In the ${seoPluginName} Social tab, upload a dedicated 1200 × 630 px landscape graphic so preview thumbnails render crisply on social platforms.\n\n`;

  if (stepSeo) {
    md += renderStepScreenshot(stepSeo, "SEO Meta Tags & Social Snippet Configuration");
  }

  md += `---\n\n`;

  // 12. Cache & Publishing
  md += `## 12. Publishing Workflow, Cache Purging & Live Verification\n\n`;
  md += `To guarantee that published updates are immediately visible to global visitors without caching delay, follow this 5-step protocol:\n\n`;

  md += `### The 5-Step Publishing Protocol\n`;
  md += `1. **Preview**: Click *Preview Changes* in WordPress or Elementor to confirm visual formatting.\n`;
  md += `2. **Publish / Update**: Click the green/blue **Update** button once. Wait for the confirmation notice.\n`;
  md += `3. **Purge Cache**: Locate the **${cachePluginName}** menu in the top black admin bar -> click **Purge All / Clear Cache**.\n`;
  md += `4. **Open Private Window**: Open a fresh **Incognito / Private Browsing Window** in Google Chrome or Safari.\n`;
  md += `5. **Live Verification**: Navigate to the public URL, refresh with \`Ctrl + F5\` (or \`Cmd + Shift + R\`), and verify both desktop and mobile layouts.\n\n`;

  if (stepCache) {
    md += renderStepScreenshot(stepCache, "WordPress Cache Purge & Verification Controls");
  }

  // Check for any remaining un-embedded executed screenshots to guarantee 100% inclusion
  const remainingSteps = executedSteps.filter((s) => s.screenshotUrl && !embeddedStepIds.has(s.step.id));
  if (remainingSteps.length > 0) {
    md += `## 13. Additional Administrative Workflows & Evidence\n\n`;
    remainingSteps.forEach((st) => {
      md += `### ${st.step.title}\n\n`;
      md += `> **Standard Procedure**: ${st.step.instruction}\n\n`;
      md += renderStepScreenshot(st, st.step.figureCaption || st.step.title);
    });
  }

  // 14. Troubleshooting (numbered appropriately)
  const troubleshootSectionNum = remainingSteps.length > 0 ? 14 : 13;
  const checklistSectionNum = remainingSteps.length > 0 ? 15 : 14;

  md += `## ${troubleshootSectionNum}. Emergency Troubleshooting & Decision Matrix\n\n`;
  md += `If an unexpected issue occurs during routine content editing, consult this troubleshooting matrix before contacting technical support:\n\n`;

  md += `| Symptom / Observed Issue | Probable Root Cause | Immediate Action & Remediation |\n`;
  md += `| :--- | :--- | :--- |\n`;
  md += `| **Live page still displays old content** | Server or local browser cache is serving cached HTML. | Purge ${cachePluginName} from the top toolbar, then test in a fresh Incognito window with \`Ctrl + F5\`. |\n`;
  md += `| **Uploaded image appears blurry** | Original image was too small or resized up in editor. | Re-upload an image matching the exact dimensions from Section 5 (e.g. 1920px for hero banners). |\n`;
  md += `| **Mobile layout is misaligned or overflowing** | Desktop-specific fixed margin or padding was set in Elementor. | Open Elementor -> Responsive Mode -> Mobile -> adjust widget margin and padding to 0 or auto. |\n`;
  md += `| **Inquiry notification email not received** | Email landed in spam or server mail routing delayed. | Check the ${formPath} table in the admin dashboard to verify the database captured the lead. |\n`;
  md += `| **Page returns "404 Not Found" error** | URL slug was renamed or permalink cache flushed. | Go to Settings -> Permalinks and click *Save Changes* once to rebuild WordPress rewrite rules. |\n`;
  md += `| **Accidentally deleted a paragraph or widget** | Unsaved deletion in visual editor. | In Elementor, click the History icon at the bottom left -> select the previous action step to revert. |\n`;
  md += `| **Media upload fails ("File size exceeds limit")** | File size exceeds server maximum upload setting. | Compress images with TinyPNG (< 250 KB) or flatten PDF brochures (< 5 MB) before re-uploading. |\n`;
  md += `| **"This page is currently locked by another user"** | Another administrator has the editor open. | Coordinate with your colleague to save and close the tab, or click *Take Over* if authorized. |\n`;
  md += `| **New menu item not showing on public header** | Forgot to click Save Menu or header cache active. | Return to Appearance -> Menus, click *Save Menu*, and purge ${cachePluginName}. |\n`;
  md += `| **Critical WordPress error / White screen** | Corrupt plugin or syntax fatal error. | Stop immediately. Do not attempt manual fixes. Contact Shinjiru Technical Helpdesk. |\n\n`;

  // Final Quality Checklist
  md += `## ${checklistSectionNum}. Final Quality Checklist & Sign-Off\n\n`;
  md += `Before closing an editing session, complete this pre-flight verification checklist:\n\n`;
  md += `- [ ] **Accurate Content**: All text, product specifications, and pricing have been verified against source materials.\n`;
  md += `- [ ] **Optimized Imagery**: Images comply with size guidelines (< 250 KB) and have descriptive Alt Text.\n`;
  md += `- [ ] **Tested Hyperlinks**: All internal links and external partner URLs open the correct destinations.\n`;
  md += `- [ ] **Mobile Responsiveness**: Layout verified cleanly on mobile viewports without horizontal scrolling.\n`;
  md += `- [ ] **SEO Metadata**: Meta title and description configured properly.\n`;
  md += `- [ ] **Single Update Click**: Content saved and published without duplicate concurrent sessions.\n`;
  md += `- [ ] **Cache Purged**: Server cache cleared and verified live in a private browsing window.\n\n`;

  md += `---\n\n`;

  // Official Agency Footer
  md += `### Technical Assistance & Agency Contact\n`;
  md += `**Shinjiru Technology Sdn. Bhd. (603640-V)**  \n`;
  md += `No. 19-2, Wisma Laxton, Jalan Desa, Taman Desa, Off Jalan Klang Lama, 58100 Kuala Lumpur, Malaysia.  \n`;
  md += `*(t)* +603-7987 1191 | *(e)* contactus@shinjiru.com.my | [shinjiru.com.my](https://www.shinjiru.com.my)\n`;

  return {
    title: `Master Website Handbook for ${domain}`,
    summary: `Comprehensive 15-20 page master operational manual for managing ${domain} (${blueprint.label}).`,
    markdown: sanitizeGuidebookMarkdown(md),
    stepsCount: executedSteps.length,
    readTimeMinutes: Math.max(18, Math.ceil(md.split(/\s+/).length / 200)),
    archetype: blueprint.archetype,
    sections: [
      { title: "1. Executive Overview & Support Contacts", stepsCount: 1 },
      { title: "2. Website Architecture & System Intelligence", stepsCount: 1 },
      { title: "3. System Access, Security & Editorial Safe Rules", stepsCount: 1 },
      { title: "4. WordPress Dashboard & Global Navigation Overview", stepsCount: 1 },
      { title: "5. Media Asset Management & Image Guidelines", stepsCount: 2 },
      { title: "6. Core Content Architecture & Directory Management", stepsCount: Math.max(1, cptSteps.length) },
      { title: "7. Standard Pages & Visual Page Builder (Elementor)", stepsCount: 3 },
      { title: "8. Company News, Articles & Announcements", stepsCount: 1 },
      { title: "9. Site Navigation & Header/Footer Menus", stepsCount: 1 },
      { title: "10. Customer Inquiries & Lead Management", stepsCount: 2 },
      { title: "11. Search Engine Optimization (SEO) & Social Sharing", stepsCount: 1 },
      { title: "12. Publishing Workflow, Cache Purging & Live Verification", stepsCount: 1 },
      { title: "13. Emergency Troubleshooting & Decision Matrix", stepsCount: 1 },
      { title: "14. Final Quality Checklist & Sign-Off", stepsCount: 1 },
    ],
  };
}

export function synthesizeWithTemplate(
  plan: AutomationPlan,
  executedSteps: ExecutedStep[],
  context: SiteDiscoveryContext
): GuidebookOutput {
  const archetypeKey = detectWebsiteArchetype(
    context.detectedComponents,
    context.postTypes,
    context.adminMenus
  );
  const blueprint = ARCHETYPE_BLUEPRINTS[archetypeKey];
  return synthesizeWithBlueprint(plan, executedSteps, context, blueprint);
}
