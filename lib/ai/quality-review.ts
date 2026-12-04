import { callLlm, detectLlmConfig, extractJson } from "./provider";
import type { GuidebookOutput, ExecutedStep } from "./synthesizer";
import type { SiteSystemUnderstanding } from "./system-understanding";

export interface GuideQualityReport {
  passed: boolean;
  score: number;
  blockerReasons: string[];
  warnings: string[];
  reviewer: "quality_ai" | "heuristic";
}

function imageUrls(markdown: string): string[] {
  return [...markdown.matchAll(/!\[[^\]]*]\(([^)]+)\)/g)].map((match) => match[1]).filter(Boolean);
}

function heuristicGuideReview(guidebook: GuidebookOutput, acceptedSteps: ExecutedStep[]): GuideQualityReport {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const text = guidebook.markdown.toLowerCase();

  // Detect any unstripped [Bracket Token] placeholders, demo strings, or out-of-range Chapter N references
  if (/(?<![!\\])\[[A-Z][A-Za-z0-9 +/&–—_-]{1,55}\](?![(:])/.test(guidebook.markdown)) {
    blockers.push("Guide contains unstripped square-bracket annotation tokens in reader prose.");
  }
  if (/example\.test|guidebook demo (?:headline|button)/i.test(guidebook.markdown)) {
    warnings.push("Guide contains placeholder demo text or example.test URL.");
  }
  let maxRenderedChapter = 0;
  for (const m of guidebook.markdown.matchAll(/^##\s+(\d+)\.\s+/gm)) {
    const n = parseInt(m[1], 10);
    if (Number.isFinite(n) && n > maxRenderedChapter) maxRenderedChapter = n;
  }
  if (maxRenderedChapter > 0) {
    for (const ref of guidebook.markdown.matchAll(/\bChapters?\s+(\d+)(?:\s+and\s+(\d+))?/gi)) {
      const a = parseInt(ref[1], 10);
      const b = ref[2] ? parseInt(ref[2], 10) : 0;
      if (a > maxRenderedChapter || b > maxRenderedChapter) {
        blockers.push(`Guide references Chapter ${Math.max(a, b)} when only ${maxRenderedChapter} chapters exist.`);
        break;
      }
    }
  }
  if (/add and remove sections/i.test(guidebook.markdown) && !/\b(?:delete|remove)\b[\s\S]{0,120}\b(?:section|container)\b/i.test(guidebook.markdown)) {
    warnings.push("Chapter 'Add and Remove Sections' omits instructions on removing a section.");
  }

  if (!text.includes("wordpress") && !text.includes("dashboard")) blockers.push("Guide does not teach WordPress basics.");
  if (!text.includes("do not touch")) blockers.push("Guide does not clearly list dangerous areas.");
  if (!/\bpreview\b/.test(text) || !/\bpublish|update\b/.test(text)) blockers.push("Guide does not explain preview and publish/update safety.");
  if (!/\bmedia\b/.test(text)) blockers.push("Guide does not explain media management.");
  if (!text.includes("shinjiru")) {
    blockers.push("Guide does not include Shinjiru support guidance.");
  }

  // Check for abrupt cutoffs or unclosed code fences
  const codeBlockMatches = (guidebook.markdown.match(/```/g) || []).length;
  if (codeBlockMatches % 2 !== 0) {
    blockers.push("Guide contains an unclosed code block or was truncated mid-generation.");
  }

  const urls = imageUrls(guidebook.markdown);
  const duplicateImages = urls.filter((url, index) => urls.indexOf(url) !== index);
  if (duplicateImages.length > 0) blockers.push("Guide embeds duplicate screenshot URLs.");

  const acceptedScreenshotCount = acceptedSteps.filter((step) => step.screenshotUrl).length;
  if (acceptedScreenshotCount > 0 && urls.length === 0) blockers.push("Guide has accepted visual evidence but embeds no screenshots.");
  if (acceptedScreenshotCount > 0 && urls.length > acceptedScreenshotCount + 2) warnings.push("Guide embeds more figures than accepted overview evidence; check for unnecessary repetition.");
  if (acceptedScreenshotCount >= 8 && guidebook.markdown.length < 20_000) {
    blockers.push("Guide is unexpectedly short given the number of captured workflows.");
  }

  // Text-only Method sections: each missing figure ships an explicit note.
  const missingNotes = (guidebook.markdown.match(/Screenshot missing/g) || []).length;
  if (missingNotes > 0) {
    warnings.push(`${missingNotes} section(s) ship without screenshots (see ⚠️ notes); re-scan to capture the missing evidence.`);
  }
  // Entry-path coverage: a guide teaching the Elementor entry path must show it.
  const teachesEntryPath = /entry method a: from the live website|method 1 \(step 1\)|navigating from dashboard to live website/i.test(guidebook.markdown);
  // The entry-path figure is the top admin bar, whose caption names the
  // Visit Site shortcut. (In JavaScript `[^]]` is "any character", not
  // "not ]", so the class must be written `[^\]]`.)
  const hasVisitSiteFigure = /!\[Figure[^\]]*(visit site|top admin toolbar)/i.test(guidebook.markdown);
  if (teachesEntryPath && !hasVisitSiteFigure) {
    warnings.push("Guide teaches dashboard-to-site navigation but embeds no Visit Site screenshot; clients cannot see the entry path.");
  }

  const score = Math.max(0, 100 - blockers.length * 22 - warnings.length * 4);
  return {
    passed: blockers.length === 0 && score >= Number(process.env.AI_MIN_GUIDE_SCORE || 90),
    score,
    blockerReasons: blockers,
    warnings,
    reviewer: "heuristic",
  };
}

export async function reviewGuidebookQuality(
  guidebook: GuidebookOutput,
  acceptedSteps: ExecutedStep[],
  understanding?: SiteSystemUnderstanding,
): Promise<GuideQualityReport> {
  const heuristic = heuristicGuideReview(guidebook, acceptedSteps);
  if (process.env.ENABLE_TEXT_AI === "0" || process.env.NODE_ENV === "test" || !detectLlmConfig()?.apiKey) {
    return heuristic;
  }

  try {
    const guideText = guidebook.markdown;
    const excerpt = guideText.length <= 30_000
      ? guideText
      : `${guideText.slice(0, 24_000)}\n\n[... middle of the guide omitted for length; the guide continues ...]\n\n${guideText.slice(-4_000)}`;
    const response = await callLlm(
      [
        {
          role: "system",
          content: `You are a strict final QA reviewer for client WordPress beginner guidebooks.
Reject guides that are confusing for non-technical users, leave raw [Square Bracket] tokens in prose, reference Chapter numbers higher than the actual number of chapters in the handbook, leak test domains like example.test, repeat identical screenshots for the same instruction, omit WordPress basics, omit safe publishing rules, or fail to warn about dangerous admin areas.
Two figures may intentionally show the same page when each highlights a different target with a different caption (for example, the left sidebar and the top admin toolbar). Treat those as distinct teaching figures, not duplicates. Reject only when the target, caption, and instruction genuinely repeat.
Return only JSON.`,
        },
        {
          role: "user",
          content: `Review this guidebook.

System understanding:
${JSON.stringify(understanding || {}, null, 2)}

Accepted screenshot evidence:
${JSON.stringify(acceptedSteps.map((step) => ({
  title: step.step.title,
  caption: step.step.figureCaption,
  targetSelector: step.step.targetSelector,
  labels: step.step.labels,
  url: step.currentUrl,
  visualReview: step.visualReview,
  screenshotUrl: step.screenshotUrl,
})), null, 2)}

Guidebook${guideText.length <= 30_000 ? "" : " (middle omitted, marked inline)"}:
${excerpt}

Return JSON:
{
  "passed": true,
  "score": 0-100,
  "blockerReasons": [],
  "warnings": []
}`,
        },
      ],
      { jsonMode: true, temperature: 0, maxTokens: 1200 },
    );
    const raw = extractJson<Partial<GuideQualityReport>>(response);
    const score = Number.isFinite(raw.score) ? Math.max(0, Math.min(100, Number(raw.score))) : heuristic.score;
    const blockerReasons = Array.isArray(raw.blockerReasons) ? raw.blockerReasons.map(String).filter(Boolean) : heuristic.blockerReasons;
    const warnings = Array.isArray(raw.warnings) ? raw.warnings.map(String).filter(Boolean) : heuristic.warnings;
    return {
      passed: Boolean(raw.passed) && blockerReasons.length === 0 && score >= Number(process.env.AI_MIN_GUIDE_SCORE || 90),
      score,
      blockerReasons,
      warnings,
      reviewer: "quality_ai",
    };
  } catch (error) {
    console.warn("AI guide quality review failed, falling back to heuristic quality review:", error);
    return {
      ...heuristic,
      warnings: [...heuristic.warnings, "AI guide quality review failed; heuristic quality review was used."],
    };
  }
}
