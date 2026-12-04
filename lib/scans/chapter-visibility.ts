/**
 * Pure chapter parsing, visibility filtering, and sequential renumbering.
 *
 * Shared by the Guidebook UI (`ScanGuidebookTab`), the `PATCH /chapters` API,
 * the live A4 preview (`/preview`), and PDF export (`/pdf`) so designers can
 * hide/unhide chapters after a scan without deleting evidence or re-scanning.
 */

export interface GuidebookChapterMeta {
  /** Stable slug derived from the chapter title (e.g. "products-orders"). */
  key: string;
  /** Original 1-based chapter number in the synthesized markdown. */
  number: number;
  /** Reader-facing title without the numeric prefix. */
  title: string;
  /** Number of `###` task sub-headings in this chapter. */
  stepCount: number;
  /** Number of Markdown figures (`![...](...)`) in this chapter. */
  figureCount: number;
}

interface ParsedChapterBlock extends GuidebookChapterMeta {
  raw: string;
}

function slugifyChapterTitle(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "chapter"
  );
}

function parseChapterBlocks(markdown: string): { prefix: string; chapters: ParsedChapterBlock[] } {
  if (!markdown) return { prefix: "", chapters: [] };
  const headingRe = /^##\s+(\d+)\.\s+([^\r\n]+)$/gm;
  const matches: Array<{ index: number; number: number; title: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = headingRe.exec(markdown)) !== null) {
    matches.push({
      index: m.index,
      number: parseInt(m[1], 10),
      title: m[2].trim(),
    });
  }
  if (matches.length === 0) return { prefix: markdown, chapters: [] };

  const prefix = markdown.slice(0, matches[0].index);
  const usedKeys = new Map<string, number>();
  const chapters: ParsedChapterBlock[] = matches.map((cur, i) => {
    const end = i + 1 < matches.length ? matches[i + 1].index : markdown.length;
    const raw = markdown.slice(cur.index, end).trimEnd();
    const baseKey = slugifyChapterTitle(cur.title);
    const seen = usedKeys.get(baseKey) ?? 0;
    usedKeys.set(baseKey, seen + 1);
    const key = seen === 0 ? baseKey : `${baseKey}-${seen + 1}`;
    const stepCount = (raw.match(/^###\s+/gm) || []).length;
    const figureCount = (raw.match(/!\[[^\]]*\]\([^)]+\)/g) || []).length;
    return {
      key,
      number: cur.number,
      title: cur.title,
      stepCount,
      figureCount,
      raw,
    };
  });

  return { prefix, chapters };
}

/** Extract chapter metadata from synthesized guidebook markdown. */
export function parseGuidebookChapters(markdown: string): GuidebookChapterMeta[] {
  return parseChapterBlocks(markdown).chapters.map(({ key, number, title, stepCount, figureCount }) => ({
    key,
    number,
    title,
    stepCount,
    figureCount,
  }));
}

function renumberChapterBlock(raw: string, oldNum: number, newNum: number): string {
  if (oldNum === newNum) return raw;
  return raw
    .replace(new RegExp(`^(##\\s+)${oldNum}(\\.\\s+)`, "m"), `$1${newNum}$2`)
    .replace(new RegExp(`^(###\\s+)${oldNum}(\\.\\d+\\b)`, "gm"), `$1${newNum}$2`)
    .replace(new RegExp(`(\\bFigure\\s+)${oldNum}(\\.\\d+\\b)`, "g"), `$1${newNum}$2`);
}

/**
 * Filter hidden chapters out of synthesized guidebook markdown and sequentially
 * renumber the remaining chapters (`## N.`, `### N.M`, `Figure N.M`).
 *
 * Always leaves at least one chapter visible (returns original markdown if
 * `hiddenKeys` is empty or would hide every chapter).
 */
export function applyHiddenChapters(markdown: string, hiddenKeys?: readonly string[] | null): string {
  if (!markdown || !hiddenKeys || hiddenKeys.length === 0) return markdown;
  const hiddenSet = new Set(hiddenKeys);
  const { chapters } = parseChapterBlocks(markdown);
  if (chapters.length === 0) return markdown;

  const visible = chapters.filter((ch) => !hiddenSet.has(ch.key));
  if (visible.length === 0 || visible.length === chapters.length) return markdown;

  return visible
    .map((ch, idx) => renumberChapterBlock(ch.raw, ch.number, idx + 1))
    .join("\n\n");
}
