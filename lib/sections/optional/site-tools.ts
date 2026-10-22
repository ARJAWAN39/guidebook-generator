import type { PlanStep, SiteDiscoveryContext } from "../../ai/planner";
import type { ExecutedStep } from "../../ai/synthesizer";
import type { CapabilityId } from "../capabilities";
import type { GuideRenderContext, SectionModule } from "../types";
import { buildAdminScreenStep } from "./admin-step";

/**
 * Optional module: Site Tools.
 *
 * Some sites carry extra tooling (a cache plugin, a backup plugin, a form
 * inbox, an SEO suite, a multilingual switch). Each tool is included only
 * when its own admin menu entry is present, so the chapter always shows
 * screens that really exist on this site.
 */
export const SITE_TOOLS_CHAPTER_TITLE = "Site Tools & Services";

interface ToolKind {
  key: string;
  capability: CapabilityId;
  titlePattern: RegExp;
  /** What the tool does, in one reader-facing sentence. */
  purpose: string;
  /** What to do (or not do) with it. */
  caution: string;
}

const TOOL_KINDS: ToolKind[] = [
  {
    key: "cache",
    capability: "caching",
    titlePattern: /litespeed|super\s?cache|w3\s?total\s?cache|rocket|fastest\s?cache|cloudflare|\bcache\b/i,
    purpose:
      "Caching stores a ready-made copy of each page so visitors get it faster. It also means a change you publish may not appear until the cache is cleared.",
    caution: "Clearing the cache is safe; changing cache settings is not.",
  },
  {
    key: "backups",
    capability: "backups",
    titlePattern: /jetbackup|updraft|backwpup|backupbuddy|wpvivid|dubbucket|\bbackups?\b/i,
    purpose:
      "Backups are scheduled copies of the site. Restoring one replaces live content with an older copy.",
    caution: "Never run or restore a backup yourself; ask Shinjiru Technology support.",
  },
  {
    key: "forms",
    capability: "forms",
    titlePattern: /\bforms?\b|entries|inquir|flamingo|metform|wpforms|forminator|fluentform|gravity/i,
    purpose:
      "Form entries are the messages people send through the website's contact form. Reading them is safe; editing or deleting an entry is not.",
    caution: "Forward enquiries to the right inbox; never edit an entry to tidy it up.",
  },
  {
    key: "seo",
    capability: "seo",
    titlePattern: /yoast|wpseo|rank\s?math|aioseo|seopress|all[- ]in[- ]one seo|\bseo\b/i,
    purpose:
      "Search engine settings control how the site appears in Google results, whether search engines may index it, and the title and description snippets.",
    caution: "Never switch indexing off on a live site, and never change the target keywords without the owner.",
  },
  {
    key: "multilingual",
    capability: "multilingual",
    titlePattern: /wpml|polylang|weglot|translatepress|qtranslate/i,
    purpose:
      "Language settings control which version of the site a visitor sees and which pages exist in each language.",
    caution: "Adding or removing a language changes the site structure; ask Shinjiru first.",
  },
];

interface ToolEntry {
  kind: ToolKind;
  title: string;
  urlPath: string;
}

function adminUrlToPath(url: string): string {
  if (!url) return "";
  if (!/^https?:\/\//i.test(url)) return url.replace(/^\/+/, "");
  try {
    const parsed = new URL(url);
    const marker = parsed.pathname.indexOf("/wp-admin/");
    if (marker === -1) return parsed.pathname.replace(/^\/+/, "") + parsed.search;
    return parsed.pathname.slice(marker + "/wp-admin/".length) + parsed.search;
  } catch {
    return "";
  }
}

/** Find one admin menu entry per tool kind, in menu order. */
export function detectToolEntries(ctx: SiteDiscoveryContext): ToolEntry[] {
  const entries: ToolEntry[] = [];
  const usedKinds = new Set<string>();

  const consider = (title: string, url: string) => {
    const cleanTitle = (title || "").replace(/\s+/g, " ").trim();
    if (!cleanTitle) return;
    for (const kind of TOOL_KINDS) {
      if (usedKinds.has(kind.key)) continue;
      if (!kind.titlePattern.test(cleanTitle)) continue;
      const urlPath = adminUrlToPath(url);
      if (!urlPath) continue;
      usedKinds.add(kind.key);
      entries.push({ kind, title: cleanTitle, urlPath });
      return;
    }
  };

  for (const menu of ctx.adminMenus || []) {
    consider(menu.title, menu.url);
    for (const sub of menu.subItems || []) consider(sub.title, sub.url);
  }
  return entries;
}

export function isSiteToolStep(step: PlanStep): boolean {
  return step.id.startsWith("opt-tool-");
}

function renderSiteToolsChapter(ctx: GuideRenderContext, steps: ExecutedStep[]): string {
  const captured = steps.filter((s) => s.screenshotUrl || s.fullPageScreenshotUrl);
  if (captured.length === 0) return "";
  const chapter = ctx.chapterNumber ?? 21;
  let md = `## ${chapter}. ${SITE_TOOLS_CHAPTER_TITLE}\n\n`;
  md += `This site carries extra tools alongside WordPress itself. Each screen below shows where one of them lives and what it controls. They are technical settings: look at them, understand them, and ask Shinjiru Technology support before you change anything.\n\n`;

  let index = 0;
  for (const step of captured) {
    index += 1;
    const title = step.step.title;
    md += `### ${chapter}.${index} ${title}\n`;
    md += `${step.step.instruction}\n\n`;
    md += `${ctx.renderScreenshot(step, title, `${chapter}.${index}`)}\n`;
  }

  md += `**Working with these tools.**\n\n`;
  md += `- Do take a screenshot of a tool's settings before you ask for a change, so the current value is on record.\n`;
  md += `- Do write down the exact wording of any warning you see and send it to support.\n`;
  md += `- Don't install, remove, or reconfigure any of these tools.\n`;
  md += "- Don't clear or restore anything in a hurry; the developer decides when.\n\n";
  md += `**If something looks wrong.** If a tool shows an error, a failed update, or a warning you do not understand, stop there, write down the message word for word, and send it to Shinjiru Technology support. Do not retry the action several times; repeated runs can make the problem harder to undo.\n\n`;
  return md;
}

export const siteToolsSection: SectionModule = {
  id: "optional-site-tools",
  title: SITE_TOOLS_CHAPTER_TITLE,
  capabilities: ["caching", "backups", "forms", "seo", "multilingual"],
  optional: true,
  chapterTitle: SITE_TOOLS_CHAPTER_TITLE,
  buildSteps(ctx: SiteDiscoveryContext, startIndex: number): { steps: PlanStep[]; nextIndex: number } {
    let i = startIndex;
    const steps: PlanStep[] = [];
    for (const entry of detectToolEntries(ctx)) {
      const kind = entry.kind;
      steps.push(
        buildAdminScreenStep(
          {
            id: `opt-tool-${kind.key}`,
            title: entry.title,
            urlPath: entry.urlPath,
            highlightSelector: "#wpbody-content .wrap h1, #wpbody-content .wrap h2, #wpbody-content h1, #wpbody-content h2",
            label: entry.title,
            instruction: `Open ${entry.title} in the left admin menu to reach this screen. ${kind.purpose} ${kind.caution}`,
            calloutNote: "Technical setting: review only. Ask Shinjiru before changing anything here.",
          },
          SITE_TOOLS_CHAPTER_TITLE,
          i++,
          "optional-site-tools",
        ),
      );
    }
    return { steps, nextIndex: i };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isSiteToolStep(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isSiteToolStep(s.step));
  },
  takes: [{ key: "steps", slot: "site-tools", match: (s) => isSiteToolStep(s.step), many: true }],
  renderGuide: (ctx, taken) => renderSiteToolsChapter(ctx, taken.steps || []),
};
