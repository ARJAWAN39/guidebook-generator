import { callLlm, detectLlmConfig } from "./provider";
import type { AutomationPlan, PlanStep, SiteDiscoveryContext } from "./planner";
import { guidebookSectionScope } from "./planner";
import { detectWebsiteArchetype, ARCHETYPE_BLUEPRINTS } from "./archetypes";
import type { SiteSystemUnderstanding } from "./system-understanding";
import type { VisualReview } from "./visual-review";
import type { GuideQualityReport } from "./quality-review";
import { section2, renderControlRoomSection } from "../sections/section-2";
import { renderWelcomeSection } from "../sections/section-1";
import { findArrivalElementorExecutedStep, isArrivalElementor, isEntryMethodA, isEntryMethodB, renderArrivalElementor, renderEntryMethodA, renderEntryMethodB } from "../sections/section-3-entry";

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


function findSectionExecutedLocal(
  steps: ExecutedStep[],
  usedIds: Set<string>,
  match: (step: PlanStep) => boolean,
): ExecutedStep | undefined {
  return steps.find((s) => !usedIds.has(s.step.id) && match(s.step));
}

function synthesizeBeginnerGuidebook(
  _plan: AutomationPlan,
  executedSteps: ExecutedStep[],
  context: SiteDiscoveryContext,
  blueprint: typeof ARCHETYPE_BLUEPRINTS[keyof typeof ARCHETYPE_BLUEPRINTS],
  understanding?: SiteSystemUnderstanding,
): GuidebookOutput {
  // Sections 1, 2, 3-entry only. No elementor-1..11, widgets, tasks imports.
  const domain = new URL(context.siteUrl).hostname.replace(/^www\./i, "");
  const cleanUrl = context.siteUrl.replace(/\/+$/, "");
  const guideSteps = selectGuideSteps(executedSteps);
  const usedStepIds = new Set<string>();
  const exampleFileStem = domain.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "website";
  const businessType = understanding?.businessType || blueprint.description || "WordPress website";

  const assignedStepIds = new Set<string>();
  const describeStep = (s: ExecutedStep): string =>
    `${s.step.id} (${s.step.sectionTitle} #${s.step.stepNumber} ${s.step.title})`;
  const takeStep = (pattern: RegExp, exclude?: RegExp, scope: "full" | "identity" = "full"): ExecutedStep | undefined => {
    const step = findGuideStep(guideSteps, assignedStepIds, pattern, exclude, scope);
    if (step) {
      assignedStepIds.add(step.step.id);
      return step;
    }
    process.stdout.write(`[synthesis] slot ${pattern} empty: no matching executed step\n`);
    return undefined;
  };

  const takeSectionStep = (match: (step: PlanStep) => boolean, slot: string): ExecutedStep | undefined => {
    const step = findSectionExecutedLocal(guideSteps, assignedStepIds, match);
    if (step) {
      assignedStepIds.add(step.step.id);
      process.stdout.write(`[synthesis] section slot "${slot}" took ${describeStep(step)}\n`);
      return step;
    }
    process.stdout.write(`[synthesis] section slot "${slot}" empty: no matching executed step\n`);
    return undefined;
  };

  const stepLogin = takeStep(/login|wp-login/i);
  const stepDashboard = takeSectionStep((s) => section2.ownsPlanStep(s), "dashboard");
  const stepFrontend = takeSectionStep(isEntryMethodA, "entry-method-a");
  // Live button: section-3-entry button plus planner topbar/arrival variants (no frontend-entry import).
  const isLiveButtonLocal = (s: PlanStep): boolean => {
    if (isArrivalElementor(s)) return true;
    const h = `${s.title} ${(s.labels || []).join(" ")} ${s.targetSelector || ""}`;
    return /edit with elementor.*(action shortcut|button|link)|live public website.*elementor|homepage arrival|visitor view.*homepage/i.test(h);
  };
  // Pages row: section-3-entry row link plus generic All Pages directory fallback.
  const isPagesRowLocal = (s: PlanStep): boolean => {
    if (isEntryMethodB(s)) return true;
    return /all pages|pages directory/i.test(s.title) && /edit\.php\?post_type=page/.test(s.urlPath);
  };
  const stepLiveButton = takeSectionStep(isLiveButtonLocal, "live-button");
  const stepEntryMethodB = takeSectionStep(isPagesRowLocal, "entry-method-b");

  let figureIndex = 1;
  const MISSING_SCREENSHOT_NOTE =
    `> ⚠️ **Screenshot missing:** We could not take a photo for this step. Follow the written steps above.\n\n`;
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

  const beginnerSections = [
    { title: "1. Welcome, Purpose & The 'DO NOT TOUCH' Red List Matrix", stepsCount: 1 },
    { title: "2. System Access & WordPress Control Room", stepsCount: (stepLogin ? 1 : 0) + (stepDashboard ? 1 : 0) },
    { title: "3. Elementor Visual Builder: Entry Methods", stepsCount: (stepFrontend ? 1 : 0) + (stepLiveButton ? 1 : 0) + (stepEntryMethodB ? 1 : 0) },
  ];

  let md = `# WEBSITE HANDBOOK\n`;
  md += `### Client Operations & Content Management Manual for ${domain}\n`;
  md += `**CONFIDENTIAL & PROPRIETARY**\n\n`;
  md += `This handbook is a step-by-step practical guide designed for content managers and website administrators with no technical background.\n\n`;
  md += `*Prepared by Shinjiru Technology Sdn. Bhd. Web Design & Engineering Division.*\n\n`;
  md += `---\n\n`;

  md += `## Table of Contents\n\n`;
  md += `- [1. Welcome, Purpose & The "DO NOT TOUCH" Red List Matrix](#1-welcome)\n`;
  md += `- [2. System Access & WordPress Control Room](#2-access)\n`;
  md += `- [3.1 Entry Method A: From the Live Website](#3-elementor-entry)\n`;
  md += `- [3.2 Live Edit Button](#3-live-button)\n`;
  md += `- [3.3 Entry Method B: From WordPress Backend](#3-entry-method-b)\n`;
  md += `\n---\n\n`;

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
      stepArrivalElementor: foundArrival || stepLiveButton,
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

  // Section-by-section mode: Section 1 ends here.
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

  // 3. Elementor entry methods only — section-3-entry.ts is the single source.
  md += renderEntryMethodA({
    domain,
    stepEntryMethodA: stepFrontend,
    renderScreenshot,
    missingNote: MISSING_SCREENSHOT_NOTE,
  });

  const found = findArrivalElementorExecutedStep(guideSteps, assignedStepIds);
  if (found) assignedStepIds.add(found.step.id);
  md += renderArrivalElementor({
    stepArrivalElementor: found || stepLiveButton,
    renderScreenshot,
    missingNote: MISSING_SCREENSHOT_NOTE,
  });
  md += renderEntryMethodB({
    stepEntryMethodB,
    renderScreenshot,
    missingNote: MISSING_SCREENSHOT_NOTE,
  });

  // Appendix: leftover screenshots in click order (generic figures only, no section imports).
  const leftoverSteps = guideSteps.filter(
    (step) => !usedStepIds.has(step.step.id) && (step.screenshotUrl || step.fullPageScreenshotUrl),
  );
  if (leftoverSteps.length > 0) {
    md += `## Appendix — Additional Step-by-Step Captures\n\n`;
    md += `Every screen captured during the scan is shown below in the order it was visited.\n\n`;
    leftoverSteps.forEach((step, idx) => {
      md += `### Capture ${idx + 1}: ${cleanGuideText(step.step.figureCaption || step.step.title)}\n\n`;
      md += `*Workflow: ${cleanGuideText(step.step.sectionTitle)} — ${cleanGuideText(step.step.instruction).slice(0, 220)}*\n\n`;
      md += renderScreenshot(step) || MISSING_SCREENSHOT_NOTE;
    });
  }
  const summary = `Client operations guidebook for ${domain}: sections 1-3 only (welcome, control room, entry methods).`;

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
  // Sections 1, 2, 3-entry only: legacy 14-section template disabled.
  return synthesizeBeginnerGuidebook(plan, executedSteps, context, blueprint, understanding);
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
