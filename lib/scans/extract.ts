import type { Page } from "playwright";
import { classifyHref } from "./action-classifier";
import { canonicalizeUrl, redactSensitiveText, redactUrl } from "./security";
import { shortHash } from "./crypto";
import type { TargetElement } from "./types";

interface RawTarget {
  role: string;
  label: string;
  locator: string;
  href?: string;
  sensitive: boolean;
  box: { x: number; y: number; width: number; height: number };
}

export interface ScreenAnalysis {
  title: string;
  url: string;
  canonicalUrl: string;
  screenType: string;
  adapter: string;
  signature: string;
  targets: TargetElement[];
  components: string[];
  unsupportedAreas: string[];
  metadata: Record<string, unknown>;
}

function routeShape(url: URL): string {
  const ignored = new Set(["post", "paged", "product", "item", "user_id"]);
  const entries = [...url.searchParams.entries()]
    .filter(([key]) => !ignored.has(key))
    .map(([key, value]) => `${key}=${value}`)
    .sort();
  return `${url.pathname}?${entries.join("&")}`;
}

export async function analyzeScreen(page: Page, siteOrigin: string): Promise<ScreenAnalysis> {
  const url = new URL(page.url());
  const title = await page.title();
  const facts = await page.evaluate(() => {
    const body = document.body;
    const bodyClasses = body ? [...body.classList] : [];
    const menuLabels = [...document.querySelectorAll("#adminmenu a")]
      .map((node) => (node.textContent || "").replace(/\s+/g, " ").trim())
      .filter(Boolean);
    const fieldLabels = [...document.querySelectorAll("label, .acf-label, .components-base-control__label")]
      .map((node) => (node.textContent || "").replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .slice(0, 100);
    const productType = (document.querySelector("#product-type") as HTMLSelectElement | null)?.value || "";
    return {
      bodyClasses,
      menuLabels,
      fieldLabels,
      productType,
      hasElementor: Boolean(document.querySelector("#elementor-panel, #elementor-editor-wrapper, a[href*='action=elementor']")),
      hasWooCommerce: Boolean(document.querySelector(".woocommerce-layout, #woocommerce-product-data, #menu-posts-product")),
      hasAcf: Boolean(document.querySelector(".acf-field, .acf-postbox")),
      hasBlockEditor: Boolean(document.querySelector(".block-editor, .edit-post-layout, .editor-styles-wrapper")),
      layoutSignature: [
        document.querySelectorAll("header").length,
        document.querySelectorAll("nav").length,
        document.querySelectorAll("main").length,
        document.querySelectorAll("section").length,
        document.querySelectorAll("form").length,
        body ? [...body.children].map((node) => node.tagName).join("-") : "",
      ].join(":"),
    };
  });

  const components = new Set<string>(["WordPress Core"]);
  if (facts.hasElementor || facts.menuLabels.some((label) => /elementor/i.test(label))) components.add("Elementor");
  if (facts.hasWooCommerce || facts.menuLabels.some((label) => /woocommerce|products/i.test(label))) components.add("WooCommerce");
  if (facts.hasAcf || facts.menuLabels.some((label) => /custom fields|acf/i.test(label))) components.add("Advanced Custom Fields");
  if (facts.hasBlockEditor) components.add("Gutenberg");

  let screenType = "public_page";
  let adapter = "public";
  const path = url.pathname.toLowerCase();
  if (path.includes("/wp-admin/")) {
    adapter = "wordpress-core";
    screenType = "admin_screen";
    if (path.endsWith("/wp-admin/") || path.endsWith("/wp-admin/index.php")) screenType = "dashboard";
    else if (path.endsWith("/edit.php")) screenType = "content_list";
    else if (path.endsWith("/upload.php")) screenType = "media_library";
    else if (path.endsWith("/media-new.php")) screenType = "media_upload";
    else if (path.endsWith("/post.php") || path.endsWith("/post-new.php")) screenType = "content_editor";
    else if (path.endsWith("/users.php")) screenType = "users_list";
    else if (path.endsWith("/edit-comments.php")) screenType = "comments_list";
    else if (path.endsWith("/themes.php")) screenType = "appearance";
    else if (path.endsWith("/options-general.php")) screenType = "settings";
    else if (path.endsWith("/admin.php")) screenType = "plugin_screen";

    if (facts.hasWooCommerce || url.searchParams.get("post_type") === "product") adapter = "woocommerce";
    if (facts.hasElementor || url.searchParams.get("action") === "elementor") adapter = "elementor";
    if (facts.hasAcf) adapter = adapter === "wordpress-core" ? "acf" : `${adapter}+acf`;
    if (facts.hasBlockEditor) adapter = "gutenberg";
  }

  const customPostType = facts.bodyClasses
    .find((name) => name.startsWith("post-type-") && !["post-type-post", "post-type-page", "post-type-product"].includes(name))
    ?.replace("post-type-", "");
  if (customPostType) {
    components.add(`Custom Post Type: ${customPostType}`);
    if (adapter === "wordpress-core") adapter = "custom-post-type";
  }

  const rawTargets = await extractRawTargets(page);
  const targets: TargetElement[] = rawTargets.map((raw, index) => {
    const action = raw.href
      ? classifyHref(raw.href, raw.label, siteOrigin)
      : { classification: "blocked_mutation" as const, skipReason: "Non-link controls are documented but not activated in read-only mode" };
    const { sensitive, ...safeRaw } = raw;
    return {
      id: `target-${index + 1}`,
      ...safeRaw,
      label: sensitive ? "[sensitive value redacted]" : redactSensitiveText(raw.label),
      href: raw.href ? redactUrl(raw.href) : undefined,
      ...action,
    };
  });

  const signatureSource = JSON.stringify({
    route: screenType === "public_page" ? `public:${facts.layoutSignature}` : routeShape(url),
    screenType,
    adapter,
    body: facts.bodyClasses.filter((name) => /post-type|admin_page|woocommerce|elementor|block-editor/.test(name)).sort(),
    fields: [...new Set(facts.fieldLabels)].sort(),
    productType: facts.productType,
  });
  const signature = shortHash(signatureSource);
  const unsupportedAreas = screenType === "plugin_screen" && adapter === "wordpress-core"
    ? [`Plugin page: ${url.searchParams.get("page") || title.replace(/\s*[‹—-].*$/, "").trim()}`]
    : [];

  return {
    title,
    url: redactUrl(page.url()),
    canonicalUrl: canonicalizeUrl(page.url()),
    screenType,
    adapter,
    signature,
    targets,
    components: [...components],
    unsupportedAreas,
    metadata: {
      viewport: page.viewportSize(),
      scroll: await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY })),
      fieldLabels: [...new Set(facts.fieldLabels)],
      productType: facts.productType || undefined,
      customPostType,
    },
  };
}

async function extractRawTargets(page: Page): Promise<RawTarget[]> {
  return page.evaluate(() => {
    const selector = "a[href], button, input:not([type=hidden]), select, textarea, [role=button]";
    const elements = [...document.querySelectorAll<HTMLElement>(selector)].slice(0, 500);
    return elements.flatMap((element) => {
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      if (rect.width < 2 || rect.height < 2 || style.visibility === "hidden" || style.display === "none") return [];
      if (element.closest(".notice, .update-nag, [class*='notice'], [class*='promo'], [class*='upsell'], [class*='banner'], .review-notice, .e-notice")) return [];
      const htmlElement = element as HTMLInputElement;
      const role = element.getAttribute("role") || element.tagName.toLowerCase();
      const labelledBy = element.getAttribute("aria-labelledby");
      const linkedLabel = htmlElement.id
        ? document.querySelector(`label[for="${CSS.escape(htmlElement.id)}"]`)?.textContent
        : undefined;
      const ariaLabelledText = labelledBy
        ? labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent || "").join(" ")
        : "";
      const label = (
        element.getAttribute("aria-label") ||
        ariaLabelledText ||
        linkedLabel ||
        element.getAttribute("title") ||
        element.textContent ||
        htmlElement.placeholder ||
        htmlElement.name ||
        role
      ).replace(/\s+/g, " ").trim().slice(0, 240);
      const locator = htmlElement.id
        ? `#${CSS.escape(htmlElement.id)}`
        : htmlElement.name
          ? `${element.tagName.toLowerCase()}[name="${CSS.escape(htmlElement.name)}"]`
          : `${role} >> text=${JSON.stringify(label.slice(0, 100))}`;
      return [{
        role,
        label,
        locator,
        href: element instanceof HTMLAnchorElement ? element.href : undefined,
        sensitive: Boolean(element.closest("body.users-php #the-list, body.edit-comments-php #the-comment-list, body.post-type-shop_order #the-list, body.woocommerce_page_wc-orders #the-list")),
        box: { x: rect.x + window.scrollX, y: rect.y + window.scrollY, width: rect.width, height: rect.height },
      }];
    });
  });
}

export async function extractInventory(page: Page) {
  return page.evaluate(() => {
    const bodyClasses = [...document.body.classList];
    const resourceType = bodyClasses.find((name) => name.startsWith("post-type-"))?.replace("post-type-", "") || "content";
    return [...document.querySelectorAll<HTMLElement>("#the-list tr[id], .wp-list-table tbody tr[id]")].flatMap((row) => {
      const id = row.id.replace(/^[^\d]*/, "");
      const titleNode = row.querySelector<HTMLElement>(".row-title, .title strong, td.name");
      if (!id || !titleNode) return [];
      const links = [...row.querySelectorAll<HTMLAnchorElement>("a[href]")];
      const edit = links.find((link) => /action=edit|post\.php/.test(link.href));
      const view = links.find((link) => /view/i.test(link.textContent || "") && !/preview/i.test(link.textContent || ""));
      return [{
        resourceType,
        resourceId: id,
        title: (titleNode.textContent || "Untitled").replace(/\s+/g, " ").trim(),
        editUrl: edit?.href,
        publicUrl: view?.href,
      }];
    });
  });
}

export async function extractLinks(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLAnchorElement>("a[href]")].map((anchor) => ({
      href: anchor.href,
      label: (anchor.getAttribute("aria-label") || anchor.textContent || anchor.title || "link").replace(/\s+/g, " ").trim().slice(0, 240),
    })),
  );
}
