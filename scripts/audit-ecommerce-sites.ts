import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium, type Page } from "playwright";

interface SiteEntry {
  name: string;
  url: string;
  username: string;
  password: string;
}

interface MenuItem {
  title: string;
  path: string;
  subItems: Array<{ title: string; path: string }>;
}

interface SiteAuditResult {
  name: string;
  host: string;
  ok: boolean;
  error?: string;
  siteTitle?: string;
  adminMenus: MenuItem[];
  productEditor?: "classic" | "block" | "unknown";
  ordersMode?: "hpos" | "legacy" | "unknown";
  productTypes: string[];
  productDataTabs: string[];
  productRightBoxes: string[];
  activePlugins: string[];
}

const ROOT = process.cwd();
const CREDS_PATH = path.join(ROOT, ".audit-sites.local.json");
const OUT_DIR = path.join(ROOT, ".cache", "ecommerce-audit");

function normalizeAdminUrl(raw: string): string {
  const trimmed = raw.trim();
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const u = new URL(withProto);
  // Only append /wp-admin/ when given a bare root domain; preserve custom login slugs (e.g. WPS Hide Login).
  if (u.pathname === "" || u.pathname === "/") {
    u.pathname = "/wp-admin/";
  }
  return u.toString();
}

function cleanAdminPath(href: string, base: string): string {
  try {
    const u = new URL(href, base);
    // Strip nonces or dynamic security tokens so output stays sanitized.
    for (const key of Array.from(u.searchParams.keys())) {
      if (/nonce|token|auth|sig|key/i.test(key)) u.searchParams.delete(key);
    }
    const rel = u.pathname.replace(/^.*\/wp-admin\/?/, "") + (u.search ? u.search : "");
    return rel || "index.php";
  } catch {
    return href;
  }
}

async function signInWordPress(
  page: Page,
  adminUrl: string,
  username: string,
  password: string,
): Promise<{ ok: boolean; reason?: string }> {
  const resp = await page.goto(adminUrl, { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => null);
  const alreadyIn = await page.locator("#adminmenu").count();
  if (alreadyIn > 0) return { ok: true };

  // Detect CAPTCHA / anti-bot gates and stop cleanly without attempting bypass.
  const hasCaptcha = await page.evaluate(() => {
    const html = (document.body?.innerText || "").toLowerCase();
    return Boolean(
      document.querySelector("iframe[src*='recaptcha'], iframe[src*='turnstile'], iframe[src*='hcaptcha'], .g-recaptcha, .cf-turnstile, .h-captcha") ||
      /verify you are human|just a moment\.\.\./i.test(html),
    );
  }).catch(() => false);
  if (hasCaptcha) {
    return { ok: false, reason: "CAPTCHA or anti-bot verification present (stopped)" };
  }

  const userInput = page.locator("#user_login, input[name='log'], input[name='username']").first();
  const passInput = page.locator("#user_pass, input[name='pwd'], input[name='password']").first();
  if ((await userInput.count()) === 0 || (await passInput.count()) === 0) {
    const status = resp ? resp.status() : 0;
    const title = await page.title().catch(() => "");
    return { ok: false, reason: `No WordPress login form found (HTTP ${status}, title="${title.slice(0, 60)}")` };
  }
  await userInput.fill(username);
  await passInput.fill(password);
  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => null),
    page.locator("#wp-submit, button[type='submit'], input[type='submit']").first().click(),
  ]);
  await page.waitForSelector("#adminmenu", { timeout: 15_000 }).catch(() => null);
  if ((await page.locator("#adminmenu").count()) > 0) return { ok: true };

  // Check if logged into WooCommerce /my-account and can open /wp-admin/ directly
  const wpAdminUrl = new URL("/wp-admin/", page.url()).toString();
  await page.goto(wpAdminUrl, { waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => null);
  if ((await page.locator("#adminmenu").count()) > 0) return { ok: true };

  const loginErr = await page.locator("#login_error, .woocommerce-error").first().innerText().catch(() => "");
  const title = await page.title().catch(() => "");
  return {
    ok: false,
    reason: loginErr ? `Login error: ${loginErr.replace(/\s+/g, " ").trim().slice(0, 120)}` : `Did not reach wp-admin (title="${title.slice(0, 60)}")`,
  };
}

async function auditSite(entry: SiteEntry, browser: Awaited<ReturnType<typeof chromium.launch>>): Promise<SiteAuditResult> {
  const adminUrl = normalizeAdminUrl(entry.url);
  const host = new URL(adminUrl).hostname.replace(/^www\./, "");
  const result: SiteAuditResult = {
    name: entry.name || host,
    host,
    ok: false,
    adminMenus: [],
    productTypes: [],
    productDataTabs: [],
    productRightBoxes: [],
    activePlugins: [],
  };

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript("window.__name = window.__name || function(f){ return f; };");
  const page = await context.newPage();

  try {
    const signedIn = await signInWordPress(page, adminUrl, entry.username, entry.password);
    if (!signedIn.ok) {
      result.error = signedIn.reason || "Login failed";
      return result;
    }

    // Strict read-only guard after sign-in: block any non-GET mutation requests.
    await page.route("**/*", (route) => {
      const req = route.request();
      const method = req.method().toUpperCase();
      if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
        return route.abort();
      }
      return route.continue();
    });

    const baseAdmin = new URL("/wp-admin/", page.url()).toString();
    result.siteTitle = (await page.title()).replace(/^Dashboard\s*[‹<—–-]\s*/i, "").replace(/\s*—\s*WordPress$/i, "").trim();

    // 1. Read full left-sidebar WordPress & WooCommerce menus
    const rawMenus = await page.evaluate(() => {
      const cleanText = (el: Element | null) => {
        if (!el) return "";
        const clone = el.cloneNode(true) as HTMLElement;
        clone.querySelectorAll(".update-plugins, .awaiting-mod, .plugin-count, .screen-reader-text").forEach((n) => n.remove());
        return (clone.textContent || "").replace(/\s+/g, " ").trim();
      };
      const items: Array<{ title: string; href: string; subItems: Array<{ title: string; href: string }> }> = [];
      document.querySelectorAll("#adminmenu > li.menu-top").forEach((li) => {
        const topLink = li.querySelector<HTMLAnchorElement>(":scope > a.menu-top");
        if (!topLink) return;
        const title = cleanText(topLink.querySelector(".wp-menu-name") || topLink);
        const href = topLink.getAttribute("href") || "";
        const subItems: Array<{ title: string; href: string }> = [];
        li.querySelectorAll<HTMLAnchorElement>("ul.wp-submenu li a").forEach((a) => {
          const st = cleanText(a);
          const sh = a.getAttribute("href") || "";
          if (st) subItems.push({ title: st, href: sh });
        });
        if (title) items.push({ title, href, subItems });
      });
      return items;
    });
    result.adminMenus = rawMenus.map((m) => ({
      title: m.title,
      path: cleanAdminPath(m.href, baseAdmin),
      subItems: m.subItems.map((s) => ({ title: s.title, path: cleanAdminPath(s.href, baseAdmin) })),
    }));

    // 2. Inspect Products list (filter product types dropdown)
    await page.goto(new URL("edit.php?post_type=product", baseAdmin).toString(), { waitUntil: "domcontentloaded", timeout: 25_000 }).catch(() => null);
    result.productTypes = await page.evaluate(() => {
      const opts: string[] = [];
      document.querySelectorAll<HTMLOptionElement>("select#dropdown_product_type option").forEach((opt) => {
        const v = (opt.value || "").trim();
        const t = (opt.textContent || "").replace(/\s+/g, " ").trim();
        if (v && t) opts.push(`${t} (${v})`);
      });
      return opts;
    }).catch(() => []);

    // 3. Inspect Add New Product screen (editor mode, Product Data tabs, sidebar meta boxes)
    await page.goto(new URL("post-new.php?post_type=product", baseAdmin).toString(), { waitUntil: "domcontentloaded", timeout: 25_000 }).catch(() => null);
    await page.waitForTimeout(1200);
    const productUi = await page.evaluate(() => {
      const isBlock = Boolean(
        document.querySelector(".woocommerce-product-editor, .woocommerce-layout__header-heading, [data-template-block-id]"),
      );
      const isClassic = Boolean(document.querySelector("#woocommerce-product-data, #title"));
      const tabs: string[] = [];
      document.querySelectorAll<HTMLElement>("#woocommerce-product-data ul.product_data_tabs li a").forEach((a) => {
        const style = window.getComputedStyle(a.parentElement || a);
        if (style.display === "none") return;
        const txt = (a.textContent || "").replace(/\s+/g, " ").trim();
        if (txt) tabs.push(txt);
      });
      const rightBoxes: string[] = [];
      document.querySelectorAll<HTMLElement>("#side-sortables .postbox .hndle, #side-sortables .postbox h2").forEach((h) => {
        const txt = (h.textContent || "").replace(/\s+/g, " ").trim();
        if (txt) rightBoxes.push(txt);
      });
      return {
        editor: isBlock ? ("block" as const) : isClassic ? ("classic" as const) : ("unknown" as const),
        tabs,
        rightBoxes,
      };
    }).catch(() => ({ editor: "unknown" as const, tabs: [], rightBoxes: [] }));
    result.productEditor = productUi.editor;
    result.productDataTabs = productUi.tabs;
    result.productRightBoxes = productUi.rightBoxes;

    // 4. Inspect Orders screen (HPOS vs legacy)
    await page.goto(new URL("edit.php?post_type=shop_order", baseAdmin).toString(), { waitUntil: "domcontentloaded", timeout: 25_000 }).catch(() => null);
    const ordersUrl = page.url();
    result.ordersMode = ordersUrl.includes("page=wc-orders")
      ? "hpos"
      : ordersUrl.includes("post_type=shop_order")
        ? "legacy"
        : "unknown";

    // 5. Read active plugin names only (read-only)
    await page.goto(new URL("plugins.php?plugin_status=active", baseAdmin).toString(), { waitUntil: "domcontentloaded", timeout: 25_000 }).catch(() => null);
    result.activePlugins = await page.evaluate(() => {
      const names: string[] = [];
      document.querySelectorAll<HTMLElement>("tr.active td.plugin-title strong").forEach((el) => {
        const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (txt) names.push(txt);
      });
      return names;
    }).catch(() => []);

    result.ok = true;
    return result;
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
    return result;
  } finally {
    await context.close();
  }
}

function buildMarkdownReport(results: SiteAuditResult[]): string {
  const okResults = results.filter((r) => r.ok);
  const menuCounts = new Map<string, number>();
  const tabCounts = new Map<string, number>();
  const pluginCounts = new Map<string, number>();

  for (const r of okResults) {
    const seenMenus = new Set<string>();
    for (const m of r.adminMenus) {
      if (!seenMenus.has(m.title)) {
        seenMenus.add(m.title);
        menuCounts.set(m.title, (menuCounts.get(m.title) || 0) + 1);
      }
    }
    for (const t of new Set(r.productDataTabs)) tabCounts.set(t, (tabCounts.get(t) || 0) + 1);
    for (const p of new Set(r.activePlugins)) pluginCounts.set(p, (pluginCounts.get(p) || 0) + 1);
  }

  let md = `# E-Commerce Cross-Store Audit Report\n\n`;
  md += `Audited **${results.length}** site(s) (**${okResults.length}** succeeded).\n\n`;

  md += `## 1. Store Summary\n\n`;
  md += `| Store | Host | Status | Product Editor | Orders Mode | Menus | Active Plugins |\n`;
  md += `| --- | --- | --- | --- | --- | --- | --- |\n`;
  for (const r of results) {
    md += `| ${r.name} | \`${r.host}\` | ${r.ok ? "OK" : `Failed: ${r.error}`} | ${r.productEditor || "—"} | ${r.ordersMode || "—"} | ${r.adminMenus.length} | ${r.activePlugins.length} |\n`;
  }

  md += `\n## 2. Common Top-Level Admin Menus Across Stores\n\n`;
  md += `| Menu | Stores (${okResults.length}) |\n| --- | --- |\n`;
  for (const [menu, count] of Array.from(menuCounts.entries()).sort((a, b) => b[1] - a[1])) {
    md += `| ${menu} | ${count}/${okResults.length} |\n`;
  }

  md += `\n## 3. Product Data Tabs Across Stores\n\n`;
  md += `| Tab | Stores (${okResults.length}) |\n| --- | --- |\n`;
  for (const [tab, count] of Array.from(tabCounts.entries()).sort((a, b) => b[1] - a[1])) {
    md += `| ${tab} | ${count}/${okResults.length} |\n`;
  }

  md += `\n## 4. Per-Store Menu & WooCommerce Breakdown\n\n`;
  for (const r of okResults) {
    md += `### ${r.name} (\`${r.host}\`)\n`;
    md += `- **Product Editor:** ${r.productEditor} · **Orders Mode:** ${r.ordersMode}\n`;
    md += `- **Product Types:** ${r.productTypes.join(", ") || "None detected"}\n`;
    md += `- **Product Data Tabs:** ${r.productDataTabs.join(", ") || "None"}\n`;
    md += `- **Product Sidebar Boxes:** ${r.productRightBoxes.join(", ") || "None"}\n`;
    md += `- **Top-Level Menus:**\n`;
    for (const m of r.adminMenus) {
      const subs = m.subItems.map((s) => `${s.title} (\`${s.path}\`)`).join(", ");
      md += `  - **${m.title}** (\`${m.path}\`)${subs ? ` → ${subs}` : ""}\n`;
    }
    md += `\n`;
  }

  return md;
}

async function main() {
  const raw = await readFile(CREDS_PATH, "utf8");
  const parsed = JSON.parse(raw) as SiteEntry[];
  const ready = parsed.filter((s) => s.url?.trim() && s.username?.trim() && s.password?.trim());
  if (ready.length === 0) {
    console.log("No complete entries found in .audit-sites.local.json. Fill url, username, and password first.");
    process.exit(0);
  }

  await mkdir(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const results: SiteAuditResult[] = [];
  try {
    for (const entry of ready) {
      process.stdout.write(`Auditing ${entry.name || entry.url} (read-only)...\n`);
      const res = await auditSite(entry, browser);
      results.push(res);
      process.stdout.write(
        `  -> ${res.ok ? `OK (${res.adminMenus.length} menus, editor=${res.productEditor}, orders=${res.ordersMode})` : `FAILED: ${res.error}`}\n`,
      );
    }
  } finally {
    await browser.close();
  }

  await writeFile(path.join(OUT_DIR, "report.json"), JSON.stringify(results, null, 2), "utf8");
  await writeFile(path.join(OUT_DIR, "report.md"), buildMarkdownReport(results), "utf8");
  console.log(`\nSaved sanitized report to ${path.join(OUT_DIR, "report.md")}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
