import type { PlanStep, SiteDiscoveryContext } from "../../ai/planner";
import type { ExecutedStep } from "../../ai/synthesizer";
import type { GuideRenderContext, SectionModule } from "../types";
import { buildAdminScreenStep, type AdminScreenSpec } from "./admin-step";

/**
 * Optional module: Form Enquiries (Elementor Submissions, MetForm Entries, WPForms, etc.).
 *
 * Included automatically when the site has a detected form inbox so clients know
 * where to review incoming website leads without editing form settings.
 *
 * Selectors below were verified against live Elementor Pro (`e-form-submissions`)
 * and standard WordPress CPT entry tables (`metform-entry`), with automatic
 * Vision AI fallback via optional/owner.ts when a plugin updates its markup.
 */
export const FORMS_CHAPTER_TITLE = "Form Enquiries";

interface FormInboxMatch {
  key: string;
  title: string;
  urlPath: string;
  highlightSelector: string;
  label: string;
  instruction: string;
  calloutNote: string;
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

function collectMenuPaths(ctx: SiteDiscoveryContext): Array<{ title: string; path: string }> {
  const items: Array<{ title: string; path: string }> = [];
  for (const menu of ctx.adminMenus || []) {
    const p = adminUrlToPath(menu.url || "");
    if (p) items.push({ title: (menu.title || "").trim(), path: p });
    for (const sub of menu.subItems || []) {
      const sp = adminUrlToPath(sub.url || "");
      if (sp) items.push({ title: (sub.title || "").trim(), path: sp });
    }
  }
  return items;
}

export function detectFormInboxEntries(ctx: SiteDiscoveryContext): FormInboxMatch[] {
  const items = collectMenuPaths(ctx);
  const found: FormInboxMatch[] = [];
  const seenKeys = new Set<string>();

  const hasPath = (re: RegExp) => items.find((item) => re.test(item.path));

  const elementorSub = hasPath(/page=e-form-submissions/i);
  if (elementorSub) {
    seenKeys.add("elementor-submissions");
    found.push({
      key: "elementor-submissions",
      title: "View Elementor Form Submissions",
      urlPath: "admin.php?page=e-form-submissions",
      highlightSelector:
        ".e-form-submissions-list-table thead, button.e-export-button, .e-form-submissions-search, table.e-form-submissions-list-table",
      label: "Form Submissions",
      instruction:
        "1. In the left sidebar, open **Elementor → Submissions** to review messages sent through your website forms.\n2. Click any entry to read the full enquiry, or click **Export All to CSV** if you need a spreadsheet copy for your sales team.",
      calloutNote: "Review and export enquiries here — avoid permanently deleting customer messages.",
    });
  }

  const metformEntry = hasPath(/post_type=metform-entry/i);
  if (metformEntry) {
    seenKeys.add("metform-entries");
    found.push({
      key: "metform-entries",
      title: "View MetForm Entries",
      urlPath: "edit.php?post_type=metform-entry",
      highlightSelector:
        "#posts-filter table.wp-list-table thead, #posts-filter table.wp-list-table, .wrap .wp-list-table",
      label: "MetForm Entries",
      instruction:
        "1. In the left sidebar, open **MetForm → Entries** to see incoming enquiries submitted via MetForm.\n2. Click any entry title in the table to view the visitor's contact details and message.",
      calloutNote: "Only review entries under MetForm → Entries; leave MetForm → Settings untouched.",
    });
  }

  if (found.length === 0) {
    const generic = items.find((item) =>
      /wpforms-entries|fluent_forms_all_entries|flamingo_inbound|gf_entries|forminator-entries|post_type=flamingo_inbound/i.test(
        item.path,
      ),
    );
    if (generic && !seenKeys.has("generic-forms")) {
      found.push({
        key: "generic-forms",
        title: `View ${generic.title || "Form Entries"}`,
        urlPath: generic.path,
        highlightSelector:
          "#posts-filter table.wp-list-table thead, table.wp-list-table, .wpforms-admin-content, .ff_entries_table",
        label: generic.title || "Form Entries",
        instruction:
          `1. In the left sidebar, open **${generic.title || "Form Entries"}** to view messages submitted through your website contact forms.\n2. Click any row to read the full enquiry details.`,
        calloutNote: "Reading or exporting form enquiries is safe; do not edit plugin form settings.",
      });
    }
  }

  return found.slice(0, 2);
}

export function isFormsStep(step: PlanStep): boolean {
  return step.id.startsWith("opt-form-");
}

function renderFormsChapter(ctx: GuideRenderContext, steps: ExecutedStep[]): string {
  const captured = steps.filter((s) => s.screenshotUrl || s.fullPageScreenshotUrl);
  if (captured.length === 0) return "";
  const chapter = ctx.chapterNumber ?? 21;
  let md = `## ${chapter}. ${FORMS_CHAPTER_TITLE}\n\n`;
  md += `Every enquiry submitted through your website's contact or quote forms is stored safely in WordPress in addition to email notifications. Use this section to review or export leads.\n\n`;

  let index = 0;
  for (const step of captured) {
    index += 1;
    const title = step.step.title;
    md += `### ${chapter}.${index} ${title}\n`;
    md += `${step.step.instruction}\n\n`;
    md += `${ctx.renderScreenshot(step, title, `${chapter}.${index}`)}\n`;
  }

  md += `> Check this inbox occasionally even if you receive email alerts — if a notification lands in spam, the original enquiry is still saved here.\n\n`;
  return md;
}

export const formsSection: SectionModule = {
  id: "optional-forms",
  title: FORMS_CHAPTER_TITLE,
  capability: "forms",
  optional: true,
  chapterTitle: FORMS_CHAPTER_TITLE,
  buildSteps(ctx: SiteDiscoveryContext, startIndex: number): { steps: PlanStep[]; nextIndex: number } {
    let i = startIndex;
    const specs: AdminScreenSpec[] = detectFormInboxEntries(ctx).map((entry) => ({
      id: `opt-form-${entry.key}`,
      title: entry.title,
      urlPath: entry.urlPath,
      highlightSelector: entry.highlightSelector,
      label: entry.label,
      instruction: entry.instruction,
      calloutNote: entry.calloutNote,
    }));
    const steps = specs.map((spec) => buildAdminScreenStep(spec, FORMS_CHAPTER_TITLE, i++, "optional-forms"));
    return { steps, nextIndex: i };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isFormsStep(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isFormsStep(s.step));
  },
  takes: [{ key: "steps", slot: "forms", match: (s) => isFormsStep(s.step), many: true }],
  renderGuide: (ctx, taken) => renderFormsChapter(ctx, taken.steps || []),
};
