import type { PlanStep, SiteDiscoveryContext } from "../../ai/planner";
import type { ExecutedStep } from "../../ai/synthesizer";
import type { GuideRenderContext, SectionModule } from "../types";
import { buildAdminScreenStep, type AdminScreenSpec } from "./admin-step";

/**
 * Optional module: Products & Orders (WooCommerce E-Commerce).
 *
 * Included only when the site runs a shop (capability "ecommerce").
 * Covers ONLY the daily client-safe store tasks (Products, Add/Edit Product
 * Title/Price/Stock/Image, Categories, and Orders) — never WooCommerce
 * Settings, Payments, Tax, or Shipping.
 *
 * Uses Deterministic DOM-first selectors; if WooCommerce updates its editor
 * markup, optional/owner.ts returns count: 0 so Vision AI (Set-of-Mark)
 * automatically locates and boxes the control.
 */
export const ECOMMERCE_CHAPTER_TITLE = "Products & Orders";

function hasCouponsEnabled(ctx: SiteDiscoveryContext): boolean {
  if ((ctx.postTypes || []).some((pt) => /shop_coupon/i.test(pt))) return true;
  for (const menu of ctx.adminMenus || []) {
    if (/post_type=shop_coupon|coupons/i.test(`${menu.title || ""} ${menu.url || ""}`)) return true;
    for (const sub of menu.subItems || []) {
      if (/post_type=shop_coupon|\bcoupons\b/i.test(`${sub.title || ""} ${sub.url || ""}`)) return true;
    }
  }
  return false;
}

function hasAcfPlugin(ctx: SiteDiscoveryContext): boolean {
  const signal = [
    ...(ctx.detectedComponents || []),
    ...(ctx.postTypes || []),
  ]
    .join(" ")
    .toLowerCase();
  if (/advanced-custom-fields|acf-field-group|\bacf\b/.test(signal)) return true;
  for (const menu of ctx.adminMenus || []) {
    if (/post_type=acf-field-group|\bacf\b|custom fields/i.test(`${menu.title || ""} ${menu.url || ""}`)) return true;
    for (const sub of menu.subItems || []) {
      if (/post_type=acf-field-group/i.test(sub.url || "")) return true;
    }
  }
  return false;
}

function resolveOrdersUrlPath(ctx: SiteDiscoveryContext): string {
  for (const menu of ctx.adminMenus || []) {
    if (/page=wc-orders/i.test(menu.url || "")) return "admin.php?page=wc-orders";
    for (const sub of menu.subItems || []) {
      if (/page=wc-orders/i.test(sub.url || "")) return "admin.php?page=wc-orders";
    }
  }
  return "edit.php?post_type=shop_order";
}

function specs(ctx: SiteDiscoveryContext): AdminScreenSpec[] {
  const list: AdminScreenSpec[] = [
    {
      id: "opt-ecom-products",
      title: "All Products & Add New Product",
      urlPath: "edit.php?post_type=product",
      highlightSelector: 'a.page-title-action, a[href*="post-new.php?post_type=product"]',
      label: "Add New Product",
      instruction:
        "1. In the left sidebar, click **Products → All Products** to view your store catalogue (stock status, category, and filters).\n2. Click **Add new product** at the top to create a new listing, or click any product name in the table to edit an existing item.",
      calloutNote: "Use Add new product for a new item, or click an existing product title to update its details or stock.",
    },
    {
      id: "opt-ecom-add-product",
      title: "Enter Product Name & Description",
      urlPath: "post-new.php?post_type=product",
      action: "click",
      highlightSelector: '#title, input[name="post_title"], [data-testid="product-name-input"], .woocommerce-product-name-field input',
      label: "Product Name",
      instruction:
        "1. Type the clear customer-facing **Product name** in the top field.\n2. Enter the product description in the main editor below. Nothing appears on the live store until you click **Publish**.",
      calloutNote: "Keep product names short and searchable — customers see this exact title on the store page.",
    },
  ];

  if (hasAcfPlugin(ctx)) {
    list.push({
      id: "opt-ecom-product-acf",
      title: "Fill Custom Product Fields (ACF)",
      urlPath: "post-new.php?post_type=product",
      action: "click",
      highlightSelector: '.postbox.acf-postbox, [id^="acf-group_"], .acf-fields',
      label: "Custom Product Fields (ACF)",
      instruction:
        "1. Scroll to the **Custom Fields** box below the description — these fields populate your store's custom product layout (such as subtitle, technical specifications, or downloadable brochure link).\n2. Fill in only the fields needed for this item. Never edit **ACF → Field Groups** in the left sidebar.",
      calloutNote: "Enter product content here only — editing ACF Field Groups in the left menu can break page layouts.",
    });
  }

  list.push(
    {
      id: "opt-ecom-product-price",
      title: "Set Price & Stock (Product Data)",
      urlPath: "post-new.php?post_type=product",
      action: "click",
      highlightSelector: '#woocommerce-product-data, #_regular_price, .woocommerce_options_panel, [data-template-block-id="product-pricing-group-field"]',
      label: "Product Data — Price & Stock",
      instruction:
        "1. Scroll down to the **Product data** box and open the **General** tab to enter the **Regular price** and optional **Sale price** (leave blank if this product is an enquiry-only catalogue item).\n2. Open the **Inventory** tab in the same box to enter the **SKU** and set **Stock status** (*In stock* or *Out of stock*).",
      calloutNote: "Prices and stock status go live immediately after you click Publish or Update.",
    },
    {
      id: "opt-ecom-product-image",
      title: "Set Product Image & Publish",
      urlPath: "post-new.php?post_type=product",
      action: "click",
      highlightSelector: '#postimagediv, #set-post-thumbnail, #publishing-action #publish, [data-template-block-id="product-images-section"]',
      label: "Product Image",
      instruction:
        "1. In the right sidebar, tick the appropriate **Product categories** and click **Set product image** to upload the main photo (use **Product gallery** below it for extra angles).\n2. Click **Save Draft** to preview safely, or click **Publish** (or **Update**) in the top-right box to make the product live.",
      calloutNote: "Always check the product photo, custom fields, and categories before clicking Publish.",
    },
    {
      id: "opt-ecom-categories",
      title: "Manage Product Categories",
      urlPath: "edit-tags.php?taxonomy=product_cat&post_type=product",
      highlightSelector: '#addtag, form#addtag, .form-wrap',
      label: "Add New Category",
      instruction:
        "1. Open **Products → Categories** from the left menu.\n2. Enter a **Name**, choose a **Parent category** if needed, upload a **Thumbnail**, and click **Add new category** — or click an existing category on the right to edit it.",
      calloutNote: "Categories control how products are grouped on your storefront menus and filters.",
    },
    {
      id: "opt-ecom-orders",
      title: "View & Manage Customer Orders",
      urlPath: resolveOrdersUrlPath(ctx),
      highlightSelector: '#wc-orders-filter table.wp-list-table, #posts-filter table.wp-list-table, .wc-orders-list-table, .woocommerce-BlankState, .wrap .wp-list-table',
      label: "Customer Orders",
      instruction:
        "1. Open **WooCommerce → Orders** in the left sidebar to see incoming customer purchases, payment status, and order totals.\n2. Click an order number to review shipping details and update its status (for example, from **Processing** to **Completed** once dispatched).",
      calloutNote: "Treat Orders as a fulfilment record — never edit product catalogue prices from an order screen.",
    },
  );

  if (hasCouponsEnabled(ctx)) {
    list.push({
      id: "opt-ecom-coupons",
      title: "Create & Manage Discount Coupons",
      urlPath: "post-new.php?post_type=shop_coupon",
      action: "click",
      highlightSelector: '#woocommerce-coupon-data, #coupon_options, #title, input[name="post_title"]',
      label: "Coupon Data & Discount",
      instruction:
        "1. In the left sidebar, go to **Marketing → Coupons** and click **Add new coupon**.\n2. Enter the **Coupon code** at the top, choose the **Discount type** (percentage or fixed amount), **Coupon amount**, and optional expiry date inside **Coupon data**, then click **Publish**.",
      calloutNote: "Always set an expiry date or usage limit before sharing a promo code publicly.",
    });
  }

  return list;
}

export function isEcommerceStep(step: PlanStep): boolean {
  return step.id.startsWith("opt-ecom-");
}

function renderEcommerceChapter(ctx: GuideRenderContext, steps: ExecutedStep[]): string {
  const captured = steps.filter((s) => s.screenshotUrl || s.fullPageScreenshotUrl);
  if (captured.length === 0) return "";
  const chapter = ctx.chapterNumber ?? 20;
  let md = `## ${chapter}. ${ECOMMERCE_CHAPTER_TITLE}\n\n`;
  md += `Use this section to add or update store products, organize categories, and track customer orders. Leave **WooCommerce → Settings** (Payments, Shipping, Tax) untouched so checkout and payment gateways stay intact.\n\n`;

  let index = 0;
  for (const step of captured) {
    index += 1;
    const title = step.step.title;
    md += `### ${chapter}.${index} ${title}\n`;
    md += `${step.step.instruction}\n\n`;
    md += `${ctx.renderScreenshot(step, title, `${chapter}.${index}`)}\n`;
  }

  md += `> Never change WooCommerce **Settings → Payments, Shipping, or Tax** and never edit **ACF → Field Groups** without contacting Shinjiru Support. Do not delete products that have past customer orders — change their status to **Draft** instead.\n\n`;
  md += `*Tip: After publishing or updating a product price, open the product page in a private/incognito browser window to confirm the price, photo, and stock display properly.*\n\n`;
  return md;
}

export const ecommerceSection: SectionModule = {
  id: "optional-ecommerce",
  title: ECOMMERCE_CHAPTER_TITLE,
  capability: "ecommerce",
  optional: true,
  chapterTitle: ECOMMERCE_CHAPTER_TITLE,
  buildSteps(ctx: SiteDiscoveryContext, startIndex: number): { steps: PlanStep[]; nextIndex: number } {
    let i = startIndex;
    const steps = specs(ctx).map((spec) => buildAdminScreenStep(spec, ECOMMERCE_CHAPTER_TITLE, i++, "optional-ecommerce"));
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
