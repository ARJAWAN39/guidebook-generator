import type { PlanStep, SiteDiscoveryContext } from "../../ai/planner";
import type { ExecutedStep } from "../../ai/synthesizer";
import type { GuideRenderContext, SectionModule } from "../types";
import { buildAdminScreenStep } from "./admin-step";

/**
 * Optional module: Products & Orders.
 *
 * Included only when the site actually runs a shop (capability "ecommerce").
 * When the plugin is absent the whole chapter is omitted — a client never
 * reads about a catalogue the site does not have.
 */
export const ECOMMERCE_CHAPTER_TITLE = "Products & Orders";

const PRODUCT_LIST_SELECTOR = "#the-list, .wp-list-table";

function specs(): Array<{ id: string; title: string; urlPath: string; label: string; instruction: string }> {
  return [
    {
      id: "opt-ecom-products",
      title: "Products List",
      urlPath: "edit.php?post_type=product",
      label: "Products List",
      instruction:
        "Open Products in the admin menu to see every item in the catalogue. Each row shows the product name, status, price, and stock. Nothing changes until you open a product and save it.",
    },
    {
      id: "opt-ecom-categories",
      title: "Product Categories",
      urlPath: "edit-tags.php?taxonomy=product_cat",
      label: "Product Categories",
      instruction:
        "Product categories group the catalogue the way the website shows it. Renaming a category changes the pages visitors see, so agree the new name before you edit it.",
    },
    {
      id: "opt-ecom-orders",
      title: "Orders List",
      urlPath: "edit.php?post_type=shop_order",
      label: "Orders List",
      instruction:
        "Orders lists what customers have bought: who ordered, what, how much, and whether the order is paid, shipped, or still open. Treat this screen as a record to read, not a place to change prices.",
    },
  ];
}

export function isEcommerceStep(step: PlanStep): boolean {
  return step.id.startsWith("opt-ecom-");
}

function renderEcommerceChapter(ctx: GuideRenderContext, steps: ExecutedStep[]): string {
  const captured = steps.filter((s) => s.screenshotUrl || s.fullPageScreenshotUrl);
  if (captured.length === 0) return "";
  const chapter = ctx.chapterNumber ?? 20;
  let md = `## ${chapter}. ${ECOMMERCE_CHAPTER_TITLE}\n\n`;
  md += `Products and orders are the commercial side of the site. The catalogue lists what you sell; orders list what customers have bought. A change to a product can change its price, its stock, and what a visitor sees on the website the moment you save it, so read a record fully before you edit it.\n\n`;

  let index = 0;
  for (const step of captured) {
    index += 1;
    const title = step.step.title;
    md += `### ${chapter}.${index} ${title}\n`;
    md += `${step.step.instruction}\n\n`;
    md += `${ctx.renderScreenshot(step, title, `${chapter}.${index}`)}\n`;
  }

  md += `**Before you change a product.** Write down the current name, price, and stock first. Save one product, then check it on the live site in a private window before you move to the next one.\n\n`;
  md += `**Do's and don'ts.**\n\n`;
  md += `- Do check the stock count before you promise an item is available.\n`;
  md += `- Do use product categories to match the groups the website already shows.\n`;
  md += `- Do read an order for the details you need, then close the screen without changing it.\n`;
  md += `- Don't change a price from the Orders screen.\n`;
  md += `- Don't delete a product that has past orders; move it to Draft instead.\n`;
  md += `- Don't publish a product before its photo, description, and stock are right.\n\n`;
  md += `**If something looks wrong.** If an order shows the wrong total, do not edit the order to match. Write down the order number, the item, and the amount and send it to Shinjiru Technology support. If a product will not save, copy the message on screen, press Cancel, and report it rather than retrying repeatedly.\n\n`;
  return md;
}

export const ecommerceSection: SectionModule = {
  id: "optional-ecommerce",
  title: ECOMMERCE_CHAPTER_TITLE,
  capability: "ecommerce",
  optional: true,
  chapterTitle: ECOMMERCE_CHAPTER_TITLE,
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number): { steps: PlanStep[]; nextIndex: number } {
    let i = startIndex;
    const steps = specs().map((spec) =>
      buildAdminScreenStep(
        {
          ...spec,
          highlightSelector: PRODUCT_LIST_SELECTOR,
          calloutNote: "Read before you change: prices and stock go live as soon as you save.",
        },
        ECOMMERCE_CHAPTER_TITLE,
        i++,
        "optional-ecommerce",
      ),
    );
    return { steps, nextIndex: i };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isEcommerceStep(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isEcommerceStep(s.step));
  },
  takes: [{ key: "steps", slot: "ecommerce", match: (s) => isEcommerceStep(s.step), many: true }],
  renderGuide: (ctx, taken) => renderEcommerceChapter(ctx, taken.steps || []),
};
