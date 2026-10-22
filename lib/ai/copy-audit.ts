/**
 * Reader-facing copy guard.
 *
 * The guide is written for the client, not for the person operating the
 * scanner. Production text must never describe the crawler, the evidence
 * run, a temporary capture state, or a read-only tour. Those details belong
 * in code comments and scan findings, never in the handbook the client reads.
 */

const CRAWLER_META_RULES: Array<{ id: string; pattern: RegExp }> = [
  { id: "crawler", pattern: /\bcrawler\b/i },
  {
    id: "scan-process",
    pattern:
      /\bautomated scan\b|\bthis scan\b|\bthe scan (?:waits|preserves|never|does|captures|hides|uses|runs|starts|opens|clicks)\b|\bduring (?:this|the) scan\b/i,
  },
  { id: "tour", pattern: /\bduring this tour\b|\bthis tour\b|\bthe tour\b/i },
  {
    id: "figure-meta",
    pattern:
      /\bthe figures (?:show|use|stop|are|start|display|open|keep)\b|\bthis figure\b|\bthe figure (?:shows|uses|stops)\b/i,
  },
  {
    id: "read-only-preview",
    pattern: /\bread-only preview\b|\bread-only status\b|\bread-only Site Health\b/i,
  },
  { id: "temporary-draft", pattern: /\btemporary empty (?:auto-)?draft\b/i },
];

/** Returns stable rule ids for every crawler-meta phrase found in the copy. */
export function findCrawlerMetaLanguage(markdown: string): string[] {
  const found = new Set<string>();
  for (const rule of CRAWLER_META_RULES) {
    if (rule.pattern.test(markdown)) found.add(rule.id);
  }
  return [...found];
}
