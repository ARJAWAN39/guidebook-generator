import type { SiteDiscoveryContext } from "../ai/planner";

/**
 * Capability detection.
 *
 * Optional guidebook modules are gated on what the site actually has. A
 * module is included only when its capability is detected; when the plugin is
 * absent the module is omitted entirely rather than shown as a gap, because a
 * chapter about a plugin the client does not have is noise, not coverage.
 *
 * Detection reads three signals the scan already collects:
 *  - detectedComponents: plugin/theme fingerprints from the admin
 *  - postTypes: custom post types registered on the site
 *  - adminMenus: the left admin menu (title + url + sub items)
 */
export type CapabilityId =
  | "elementor"
  | "ecommerce"
  | "caching"
  | "backups"
  | "forms"
  | "seo"
  | "multilingual";

function menuText(ctx: SiteDiscoveryContext): string {
  const parts: string[] = [];
  for (const menu of ctx.adminMenus || []) {
    parts.push(`${menu.title || ""} ${menu.url || ""}`);
    for (const sub of menu.subItems || []) parts.push(`${sub.title || ""} ${sub.url || ""}`);
  }
  return parts.join(" ").toLowerCase();
}

function componentText(ctx: SiteDiscoveryContext): string {
  return (ctx.detectedComponents || []).join(" ").toLowerCase();
}

function postTypeText(ctx: SiteDiscoveryContext): string {
  return (ctx.postTypes || []).join(" ").toLowerCase();
}

/**
 * A shop is only claimed when the evidence is a real shop: the WooCommerce
 * fingerprint, its post types, or admin menu URLs that point at the
 * product/order screens. A page that merely says "Products" is not a shop.
 */
function isEcommerce(ctx: SiteDiscoveryContext): boolean {
  const fingerprint = `${componentText(ctx)} ${postTypeText(ctx)}`;
  if (/woocommerce|wc-|shop_order|shop_coupon|product/.test(fingerprint)) return true;
  return /post_type=product|post_type=shop_order|page=wc-|woocommerce/.test(menuText(ctx));
}

const SIMPLE_RULES: Array<{ id: CapabilityId; pattern: RegExp }> = [
  { id: "elementor", pattern: /elementor/i },
  { id: "caching", pattern: /litespeed|wp-super-cache|w3-total-cache|wp-rocket|wp-fastest-cache|cloudflare/i },
  { id: "backups", pattern: /jetbackup|updraft|backwpup|backupbuddy|wpvivid|dubbucket/i },
  {
    id: "forms",
    pattern:
      /e-form-submissions|metform|wpforms|contact-form-7|flamingo|fluentform|gravityforms|ninja-forms|forminator|formidable/i,
  },
  { id: "seo", pattern: /yoast|wpseo|rank-math|aioseo|seopress|all-in-one-seo|the-seo-framework/i },
  { id: "multilingual", pattern: /wpml|polylang|weglot|qtranslate|translatepress/i },
];

/** All capabilities detected on this site. */
export function detectCapabilities(ctx: SiteDiscoveryContext): CapabilityId[] {
  const menu = menuText(ctx);
  const components = componentText(ctx);
  const postTypes = postTypeText(ctx);
  const found: CapabilityId[] = [];

  for (const rule of SIMPLE_RULES) {
    if (rule.pattern.test(menu) || rule.pattern.test(components) || rule.pattern.test(postTypes)) {
      found.push(rule.id);
    }
  }
  if (isEcommerce(ctx)) found.push("ecommerce");
  return found;
}

/** True when the site has the capability an optional module requires. */
export function hasCapability(ctx: SiteDiscoveryContext, id: CapabilityId): boolean {
  return detectCapabilities(ctx).includes(id);
}
