import { createHash } from "node:crypto";
import { callVisionLlm, detectLlmConfig, extractJson } from "./provider";
import type { PlanStep } from "./planner";
import type { PageInteractiveState } from "./browser-agent";
import type { ScreenAnalysis } from "../scans/extract";

export interface VisualReview {
  accepted: boolean;
  score: number;
  visualKey: string;
  blockerReasons: string[];
  warnings: string[];
  suggestedFix?: string;
  correctedTitle?: string;
  criteria: {
    correctScreen: number;
    instructionMatch: number;
    readability: number;
    annotationClarity: number;
    beginnerUsefulness: number;
    privacySafety: number;
  };
  reviewer: "vision_ai" | "heuristic";
}

export interface VisualReviewInput {
  planStep: PlanStep;
  analysis: ScreenAnalysis;
  pageState: PageInteractiveState;
  screenshot: Buffer;
  seenVisualKeys: Set<string>;
}

function clean(value?: string): string {
  return (value || "").replace(/\s+/g, " ").trim();
}

function pathShape(input: string): string {
  try {
    const url = new URL(input, "https://example.test/wp-admin/");
    const ignored = new Set(["post", "paged", "product", "item"]);
    const params = [...url.searchParams.entries()]
      .filter(([key]) => !ignored.has(key))
      .map(([key, value]) => `${key}=${value}`)
      .sort()
      .join("&");
    return `${url.pathname}?${params}`;
  } catch {
    return input.toLowerCase();
  }
}

export function makeVisualEvidenceKey(input: Pick<VisualReviewInput, "planStep" | "analysis">): string {
  const isInteractiveOrElementor =
    input.planStep.urlPath.includes("action=elementor") ||
    (input.analysis.url && input.analysis.url.includes("action=elementor")) ||
    input.planStep.action === "hover" ||
    input.planStep.action === "click" ||
    input.planStep.action === "expand_tab" ||
    /elementor|admin bar|tms plus|toolbar|edit with|widget|navigator|responsive|theme builder|inspector|style/i.test(input.planStep.title);

  if (isInteractiveOrElementor) {
    return createHash("sha256")
      .update(
        JSON.stringify({
          url: input.analysis.url || input.planStep.urlPath,
          stepTitle: input.planStep.title.toLowerCase().trim(),
          action: input.planStep.action,
          targetSelector: input.planStep.targetSelector,
        })
      )
      .digest("hex")
      .slice(0, 20);
  }

  const screenShape = pathShape(input.analysis.url || input.planStep.urlPath);
  const workflowTitle = clean(input.planStep.sectionTitle)
    .toLowerCase()
    .replace(/\b(add|new|edit|configure|details|quick|overview|screen|management)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const source = JSON.stringify({
    screenShape,
    screenType: input.analysis.screenType,
    adapter: input.analysis.adapter,
    workflowTitle,
    postType: input.analysis.metadata.customPostType,
  });
  return createHash("sha256").update(source).digest("hex").slice(0, 20);
}

function defaultCriteria(score: number): VisualReview["criteria"] {
  return {
    correctScreen: score,
    instructionMatch: score,
    readability: score,
    annotationClarity: score,
    beginnerUsefulness: score,
    privacySafety: score,
  };
}

function block(score: number, visualKey: string, blockerReasons: string[], warnings: string[] = [], suggestedFix?: string): VisualReview {
  return {
    accepted: false,
    score,
    visualKey,
    blockerReasons,
    warnings,
    suggestedFix,
    criteria: defaultCriteria(score),
    reviewer: "heuristic",
  };
}

function heuristicReview(input: VisualReviewInput): VisualReview {
  const visualKey = makeVisualEvidenceKey(input);
  const combined = [
    input.planStep.title,
    input.planStep.instruction,
    input.analysis.title,
    input.analysis.url,
    input.pageState.title,
    ...input.pageState.headings,
    ...input.pageState.buttons.map((button) => button.text),
  ].join(" ").toLowerCase();

  const isInteractiveOrElementor =
    input.planStep.urlPath.includes("action=elementor") ||
    (input.analysis.url && input.analysis.url.includes("action=elementor")) ||
    input.planStep.action === "hover" ||
    input.planStep.action === "click" ||
    input.planStep.action === "expand_tab" ||
    /elementor|admin bar|tms plus|toolbar|edit with|widget|navigator|responsive|theme builder|inspector|style/i.test(input.planStep.title);

  if (input.seenVisualKeys.has(visualKey)) {
    return block(20, visualKey, ["This workflow already has a visually equivalent screenshot."], [], "Use the existing accepted screenshot or navigate to a genuinely different workflow screen.");
  }
  if (input.screenshot.byteLength < 5_000) {
    return block(25, visualKey, ["Screenshot file is too small to be reliable evidence."], [], "Wait for the page to finish loading and capture again.");
  }
  if (/\binvalid post type\b|\binvalid taxonomy\b|not found|forbidden|unauthorized|critical error|fatal error|database error/.test(combined)) {
    return block(10, visualKey, ["The page content indicates an error or inaccessible WordPress screen."], [], "Correct the target URL or skip this workflow as unavailable.");
  }
  if (/^(please wait|loading)$/i.test(clean(input.pageState.title)) && input.pageState.buttons.length === 0 && input.pageState.headings.length === 0) {
    return block(30, visualKey, ["The screen appears to still be loading."], [], "Wait longer, scroll to the actual content, and capture again.");
  }

  const hasUsefulUi =
    isInteractiveOrElementor ||
    input.pageState.buttons.length > 0 ||
    input.pageState.headings.length > 0 ||
    input.pageState.tableRows.length > 0 ||
    input.analysis.targets.length > 0;
  // Visitor-view arrival shots are informational evidence (homepage as visitors
  // see it + admin bar proving login), not interactive workflows. They must not
  // be rejected for having no buttons/headings.
  const isArrivalEvidence = /arrival|homepage|visitor view|public website|view site|visit site/i.test(
    `${input.planStep.title} ${input.planStep.instruction}`,
  );
  if (!hasUsefulUi && !isArrivalEvidence) {
    return block(40, visualKey, ["No useful visible controls or headings were detected for a beginner guide."], [], "Navigate to a screen with visible buttons, lists, fields, or headings.");
  }

  const score = 88;
  return {
    accepted: true,
    score,
    visualKey,
    blockerReasons: [],
    warnings: detectLlmConfig({ vision: true }) ? [] : ["Vision AI reviewer is not configured; heuristic review was used."],
    criteria: defaultCriteria(score),
    reviewer: "heuristic",
  };
}

function normalizeAiReview(raw: Partial<VisualReview>, visualKey: string): VisualReview {
  const score = Number.isFinite(raw.score) ? Math.max(0, Math.min(100, Number(raw.score))) : 0;
  const blockerReasons = Array.isArray(raw.blockerReasons) ? raw.blockerReasons.map(String).filter(Boolean) : [];
  const warnings = Array.isArray(raw.warnings) ? raw.warnings.map(String).filter(Boolean) : [];
  const criteria = {
    ...defaultCriteria(score),
    ...(raw.criteria || {}),
  };
  const accepted = Boolean(raw.accepted) && score >= Number(process.env.AI_MIN_VISUAL_SCORE || 85) && blockerReasons.length === 0;
  return {
    accepted,
    score,
    visualKey,
    blockerReasons: accepted ? [] : blockerReasons.length ? blockerReasons : [`Visual score ${score} is below the required threshold.`],
    warnings,
    suggestedFix: raw.suggestedFix ? String(raw.suggestedFix) : undefined,
    correctedTitle: raw.correctedTitle ? String(raw.correctedTitle) : undefined,
    criteria,
    reviewer: "vision_ai",
  };
}

export async function reviewEvidenceScreenshot(input: VisualReviewInput): Promise<VisualReview> {
  const heuristic = heuristicReview(input);
  if (!heuristic.accepted) return heuristic;

  // Default to fast, reliable heuristic review unless AI_ENABLE_VISION_REVIEW=1 is explicitly set
  if (process.env.AI_ENABLE_VISION_REVIEW !== "1") {
    return heuristic;
  }

  const config = detectLlmConfig({ vision: true });
  if (!config?.apiKey) {
    return heuristic;
  }

  const visualKey = heuristic.visualKey;
  try {
    const response = await callVisionLlm(
      {
        systemPrompt: `You are a visual QA reviewer for beginner WordPress guidebooks.
Evaluate if the screenshot matches the intended WordPress administrative screen and instruction.`,
        userPrompt: `Review this screenshot for step: ${input.planStep.title}`,
        image: input.screenshot,
      },
      { jsonMode: true, temperature: 0, maxTokens: 1200 },
    );

    return normalizeAiReview(extractJson<Partial<VisualReview>>(response), visualKey);
  } catch (error) {
    console.warn("Vision AI review failed, falling back to heuristic review:", error);
    return heuristic;
  }
}
