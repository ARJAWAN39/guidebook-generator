/**
 * Shared pure formatting & sanitization helpers used across synthesis,
 * web reader (`ScanGuidebookTab` / `GuidebookView`), and PDF export (`guidebook-pdf`).
 */

/**
 * Strips WordPress admin `<title>` chrome (`Dashboard ‹ ... — WordPress`)
 * and prefers clean discovered site names over raw admin page titles.
 */
export function cleanPreparedForTitle(
  rawTitle?: string | null,
  understandingSiteName?: string | null,
  fallbackDomain?: string,
): string {
  const cleanCandidate = (val?: string | null): string => {
    if (!val) return "";
    return val
      .replace(/^\s*(?:Dashboard|Log In|Pages|Edit Page|Posts|Media|Settings|Users)\s*[‹<—–|-]\s*/i, "")
      .replace(/\s*[—–|-]\s*WordPress\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
  };

  const fromUnderstanding = cleanCandidate(understandingSiteName);
  const fromTitle = cleanCandidate(rawTitle);

  // Prefer understanding.siteName when rawTitle was scraped from an admin screen ("Dashboard ‹ ...")
  if (rawTitle && /^\s*Dashboard\s*[‹<]/i.test(rawTitle) && fromUnderstanding) {
    return fromUnderstanding;
  }
  return fromTitle || fromUnderstanding || fallbackDomain || "Website Owner";
}

/**
 * Normalizes a stored scan URL (`https://site.com/wp-admin/`) into the clean
 * public website URL (`https://site.com`) for reader-facing display.
 */
export function cleanPublicWebsiteUrl(rawUrl?: string | null): string {
  if (!rawUrl) return "";
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);
    const cleanedPath = parsed.pathname
      .replace(/\/wp-admin(?:\/.*)?$/i, "")
      .replace(/\/wp-login\.php$/i, "")
      .replace(/\/+$/, "");
    return `${parsed.origin}${cleanedPath}`;
  } catch {
    return trimmed
      .replace(/\/wp-admin(?:\/.*)?$/i, "")
      .replace(/\/wp-login\.php$/i, "")
      .replace(/\/+$/, "");
  }
}

/**
 * Removes internal square-bracket UI annotation markers (e.g. `[Username Field]`,
 * `[Add Page]`, `[CTA Button]`) while preserving valid Markdown links `[text](url)`
 * and Markdown images `![alt](url)`.
 */
export function stripAnnotationBracketTokens(markdown: string): string {
  if (!markdown) return "";
  return (
    markdown
      // Remove space + [Capitalized Token] when NOT followed by `(` (Markdown link) or `:` (reference link)
      .replace(/(?<![!\\])[ \t]+\[[A-Z][A-Za-z0-9 +/&–—_-]{1,55}\](?![(:])/g, "")
      // Also catch tokens at start of segment or immediately after punctuation
      .replace(/(?<![!\\A-Za-z0-9])\[[A-Z][A-Za-z0-9 +/&–—_-]{1,55}\](?![(:])/g, "")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/ +([.,;:])/g, "$1")
  );
}

/**
 * Rewrites prose references to `Chapter N` (or `Chapters N and M`) when `N` exceeds
 * the highest rendered `## K.` chapter in the handbook (e.g., when Chapters 12–19 are disabled).
 */
export function repairDanglingChapterReferences(markdown: string): string {
  if (!markdown) return "";
  let maxChapter = 0;
  const headingMatches = markdown.matchAll(/^##\s+(\d+)\.\s+/gm);
  for (const m of headingMatches) {
    const n = parseInt(m[1], 10);
    if (Number.isFinite(n) && n > maxChapter) maxChapter = n;
  }
  if (maxChapter === 0) return markdown;

  const isOutOfRange = (n: number) => n > maxChapter;

  return (
    markdown
      // Specific known sentences in Chapters 1, 2, and 3 when Chapters 13/18/19 are out of scope
      .replace(
        /Chapter (\d+) explains the user tasks you may do, and Chapter (\d+) explains the settings you may review\./gi,
        (full, a, b) =>
          isOutOfRange(Number(a)) || isOutOfRange(Number(b))
            ? "Routine content edits are safe, while administrator accounts and core site settings require extra care."
            : full,
      )
      .replace(
        /Review the screens in Chapter (\d+), keep the current URLs, and ask Shinjiru before making any of these changes\./gi,
        (full, n) =>
          isOutOfRange(Number(n))
            ? "Keep the current URLs and ask Shinjiru Support before changing site addresses, permalinks, or policies."
            : full,
      )
      .replace(
        /Add Editors, Authors, Contributors, or Subscribers in Chapter (\d+); ask Shinjiru for Administrator changes, deletions, or password resets\./gi,
        (full, n) =>
          isOutOfRange(Number(n))
            ? "Ask Shinjiru Support for new user accounts, Administrator role changes, deletions, or password resets."
            : full,
      )
      .replace(
        /\*\*Users\*\* and \*\*Settings\*\* are covered in Chapters (\d+) and (\d+):/gi,
        (full, a, b) =>
          isOutOfRange(Number(a)) || isOutOfRange(Number(b))
            ? "**Users** and **Settings** control site-wide behavior:"
            : full,
      )
      .replace(
        /;\s*Chapter (\d+) covers saving, updating, and publishing\./gi,
        (full, n) =>
          isOutOfRange(Number(n))
            ? ", then click **Publish** in the top-right bar when your page is ready to go live."
            : full,
      )
      // Generic safety net for any remaining `in Chapter N` where N > maxChapter
      .replace(/\bin Chapters?\s+(\d+)(?:\s+and\s+(\d+))?/gi, (full, a, b) => {
        const na = Number(a);
        const nb = b ? Number(b) : 0;
        if (isOutOfRange(na) || (nb > 0 && isOutOfRange(nb))) {
          return "with Shinjiru Support";
        }
        return full;
      })
  );
}

/** Full reader-facing Markdown cleanup applied identically in synthesis, web reader, and PDF. */
export function cleanDisplayGuidebookMarkdown(markdown: string): string {
  if (!markdown) return "";
  return repairDanglingChapterReferences(stripAnnotationBracketTokens(markdown));
}
