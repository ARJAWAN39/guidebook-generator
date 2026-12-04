import { chromium, type BrowserContextOptions, type Page } from "playwright";
import { installBrowserGuards } from "./browser-guards";
import { chromiumHostResolverRule, redactUrl, wordpressBaseUrl } from "./security";
import type { ScanCredentials } from "./types";

export class AuthenticationBlockedError extends Error {
  code = "blocked_authentication";
}

export interface AuthenticationResult {
  storageState: BrowserContextOptions["storageState"];
  adminUrl: string;
  siteBaseUrl: string;
  title: string;
}

// Last-resort password for the frontend protection gate (Hide My Site /
// Password Protected) on the shared staging network, tried only when the
// configured gate password cannot be extracted and the scan credentials fail.
const STAGING_GATE_FALLBACK = "tms6";

async function isAuthenticatedAdmin(page: Page) {
  const title = (await page.title().catch(() => "")) || "";
  if (/503 service unavailable|502 bad gateway|504 gateway timeout|error establishing a database connection/i.test(title)) {
    return false;
  }

  if ((await page.locator("body.wp-admin").count()) > 0 || (await page.locator("#wpadminbar").count()) > 0) {
    return true;
  }

  const url = new URL(page.url());
  const onAdminPage = url.pathname.includes("/wp-admin/");
  const stillOnLoginForm = (await page.locator("#user_login, #wp-submit").count()) > 0;
  const hasAdminMenu = (await page.locator("#adminmenu, #wpadminbar").count()) > 0;
  return onAdminPage && !stillOnLoginForm && hasAdminMenu;
}

export function diagnoseAuthFailure(input: {
  finalUrl: string;
  title: string;
  bodyText?: string;
  hasChallengeElement?: boolean;
  loginErrorText?: string | null;
}): string {
  const title = (input.title || "").trim();
  const body = (input.bodyText || "").trim();
  const errorText = (input.loginErrorText || "").trim();

  if (
    /^one moment, please/i.test(title) ||
    /^loading https?:\/\//i.test(title) ||
    /your request is being verified/i.test(body)
  ) {
    return `Blocked by hosting anti-bot firewall (WebShield / JS challenge) before WordPress login loaded (${title || input.finalUrl}). Allowlist the scanner server IP on your hosting control panel or temporarily disable WebShield for this domain and retry.`;
  }

  if (input.hasChallengeElement || /^just a moment/i.test(title) || /attention required!\s*\|\s*cloudflare/i.test(title)) {
    return "The site requires MFA, CAPTCHA, SSO, or another interactive login challenge not supported in v1";
  }

  if (errorText) {
    return errorText;
  }

  if (/wp-login\.php/i.test(input.finalUrl)) {
    return `WordPress returned to the login screen (${input.finalUrl}). Verify the username, password, canonical www vs non-www Admin URL, and confirm no security plugin blocked authentication.`;
  }

  return `WordPress login did not reach the admin dashboard. Final URL: ${input.finalUrl}${title ? `; title: ${title}` : ""}`;
}

export async function loginWordPressPage(
  page: Page,
  target: URL,
  credentials: ScanCredentials,
): Promise<{ adminUrl: string; siteBaseUrl: string; title: string }> {
  const base = wordpressBaseUrl(target);
  page.setDefaultTimeout(60_000);
  page.setDefaultNavigationTimeout(60_000);

  try {
    await page.goto(new URL("wp-admin/", base).toString(), { waitUntil: "domcontentloaded", timeout: 60_000 });
    } catch {
      // If domcontentloaded timed out on slow external assets, fallback to commit or direct check
      if (!page.url() || page.url() === "about:blank") {
        await page.goto(new URL("wp-admin/", base).toString(), { waitUntil: "commit", timeout: 60_000 });
      }
    }

    // Wait for either the login form, the staging gate, or an already-authenticated dashboard to become visible.
    // This allows anti-bot JS challenges (WebShield / Imunify360) 3-5 seconds to solve automatically in headful Playwright.
    await Promise.race([
      page.locator("#user_login, input[name='log']").first().waitFor({ state: "visible", timeout: 25_000 }),
      page.locator("input[name='hwsp_motech'], input[name='password_protected_pwd']").first().waitFor({ state: "visible", timeout: 25_000 }),
      page.locator("body.wp-admin, #wpadminbar, #adminmenu").first().waitFor({ state: "visible", timeout: 25_000 }),
    ]).catch(() => undefined);

    // If Hide My Site gate is in front of the login page, unlock it first
    const gateInput = page.locator("input[name='hwsp_motech'], input[name='password_protected_pwd']").first();
    if (await gateInput.isVisible({ timeout: 2000 }).catch(() => false)) {
      const gatePassword = credentials.password || STAGING_GATE_FALLBACK;
      await gateInput.fill(gatePassword);
      await Promise.all([
        page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => undefined),
        page.locator("button[type='submit'], input[type='submit']").first().click(),
      ]);
      // Wait for login form to appear after gate unlock
      await page.locator("#user_login, input[name='log']").first().waitFor({ state: "visible", timeout: 15_000 }).catch(() => undefined);
    }

    const userField = page.locator("#user_login, input[name='log'], input[type='text']").first();
    const passField = page.locator("#user_pass, input[name='pwd'], input[type='password']").first();
    const submitBtn = page.locator("#wp-submit, input[type='submit'][name='wp-submit'], button[type='submit']").first();

    if ((await userField.count()) > 0 && (await passField.count()) > 0) {
      await userField.fill(credentials.username || "");
      await passField.fill(credentials.password || "");

      // Click submit and wait for natural navigation to complete without cutting off the login POST
      await Promise.all([
        page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => undefined),
        (await submitBtn.count()) > 0
          ? submitBtn.click({ timeout: 15_000 })
          : passField.press("Enter"),
      ]);

      // Wait for either the admin dashboard to appear, or a login error to appear
      await Promise.race([
        page.locator("body.wp-admin, #wpadminbar, #adminmenu").first().waitFor({ state: "visible", timeout: 20_000 }),
        page.locator("#login_error, .login-error").first().waitFor({ state: "visible", timeout: 20_000 }),
      ]).catch(() => undefined);
    }

    await page.waitForTimeout(500);
    const authenticated = await isAuthenticatedAdmin(page);
    if (!authenticated) {
      const challenge = await page
        .locator('input[autocomplete="one-time-code"], iframe[src*="captcha"], [class*="captcha" i], [id*="two-factor" i]')
        .count();
      const loginError = await page.locator("#login_error, .login-error").first().textContent().catch(() => null);
      const title = (await page.title().catch(() => "")).trim();
      const bodyText = await page.locator("body").textContent().catch(() => "");
      const finalUrl = redactUrl(page.url());
      throw new AuthenticationBlockedError(
        diagnoseAuthFailure({
          finalUrl,
          title,
          bodyText: bodyText || "",
          hasChallengeElement: challenge > 0,
          loginErrorText: loginError,
        }),
      );
    }

    const title = (await page.title()).replace(/\s*[‹—-]\s*WordPress\s*$/i, "").trim() || "WordPress Site";
    if (/503 service unavailable|502 bad gateway|504 gateway timeout|error establishing a database connection/i.test(title)) {
      throw new AuthenticationBlockedError(
        `The target website is currently unavailable (${title}). Please verify the website is online and retry.`,
      );
    }
    const authenticatedBase = wordpressBaseUrl(new URL(page.url()));

    // Check and unlock frontend password protection gates (e.g. Hide My Site or Password Protected plugin)
    try {
      await page.goto(authenticatedBase.toString(), { waitUntil: "domcontentloaded", timeout: 15_000 });
      const gateInput = page.locator("input[name='hwsp_motech'], input[name='password_protected_pwd']").first();
      if (await gateInput.isVisible({ timeout: 3000 }).catch(() => false)) {
        let gatePassword = "";

        // Attempt 1: If Hide My Site is active, extract the configured
        // password from admin options (same tab, then back to the gate).
        try {
          await page.goto(new URL("wp-admin/options-general.php?page=hide_my_site-setting-admin", authenticatedBase).toString(), {
            waitUntil: "domcontentloaded",
            timeout: 15_000,
          });
          gatePassword = await page.locator("#hide_my_site_password").inputValue().catch(() => "");
          await page.goto(authenticatedBase.toString(), { waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => undefined);
        } catch {
          // non-fatal
        }

        // Attempt 2: Fallback to the scan credentials password, then the
        // shared staging gate key used across the six.my test network.
        if (!gatePassword) {
          gatePassword = credentials.password || "";
        }

        if (gatePassword) {
          await gateInput.fill(gatePassword);
          await Promise.all([
            page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15_000 }),
            page.locator("button[type='submit'], input[type='submit']").first().click(),
          ]).catch(() => undefined);

          // Retry with the shared staging gate key if still gated and the
          // credentials password did not open it.
          const stillGated = await page.locator("input[name='hwsp_motech']").first().isVisible({ timeout: 2000 }).catch(() => false);
          if (stillGated && gatePassword !== STAGING_GATE_FALLBACK) {
            await page.locator("input[name='hwsp_motech']").first().fill(STAGING_GATE_FALLBACK);
            await Promise.all([
              page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15_000 }),
              page.locator("button[type='submit'], input[type='submit']").first().click(),
            ]).catch(() => undefined);
          }
        }
      }
    } catch {
      // Non-fatal, proceed with authenticated session
    }

    return {
      adminUrl: new URL("wp-admin/", authenticatedBase).toString(),
      siteBaseUrl: authenticatedBase.toString(),
      title,
    };
}

export interface BridgeManifest {
  version: string;
  generated_at: string;
  site: {
    name: string;
    description: string;
    url: string;
    wp_version: string;
    language: string;
    timezone: string;
    theme: {
      name: string;
      version: string;
      author: string;
      template: string;
    };
  };
  features: {
    has_elementor: boolean;
    has_woocommerce: boolean;
    has_wpforms: boolean;
    has_cf7: boolean;
    has_gravityforms: boolean;
  };
  plugins: Array<{
    name: string;
    plugin: string;
    version: string;
    active: boolean;
  }>;
  pages: Array<{
    id: number;
    title: string;
    slug: string;
    url: string;
    status: string;
    is_front_page: boolean;
    is_posts_page: boolean;
    edit_url: string;
    elementor_edit_url: string | null;
    template: string;
  }>;
  post_types: Record<string, { label: string; hierarchical: boolean }>;
  admin_menu: Array<{
    title: string;
    url: string;
    capability: string;
    menu_slug: string;
    sub_items?: Array<{ title: string; url: string; capability: string }>;
  }>;
}

export async function fetchSiteManifest(target: URL, apiKey: string): Promise<BridgeManifest | null> {
  const base = wordpressBaseUrl(target);
  const manifestEndpoint = new URL("wp-json/guidebook/v1/manifest", base).toString();
  try {
    const res = await fetch(manifestEndpoint, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    return (await res.json()) as BridgeManifest;
  } catch {
    return null;
  }
}

export async function authenticateWithBridge(
  page: Page,
  target: URL,
  apiKey: string,
): Promise<{ adminUrl: string; siteBaseUrl: string; title: string }> {
  const base = wordpressBaseUrl(target);
  const sessionEndpoint = new URL("wp-json/guidebook/v1/session", base).toString();

  let sessionData: { success?: boolean; login_url?: string; message?: string; code?: string };
  try {
    const res = await fetch(sessionEndpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(20_000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      let msg = `HTTP ${res.status}`;
      try {
        const json = JSON.parse(errText);
        msg = json.message || json.code || msg;
      } catch {
        if (errText) msg = errText.slice(0, 150);
      }
      throw new AuthenticationBlockedError(
        `Guidebook Bridge authentication rejected (${msg}). Verify the Bridge API Key in WordPress (Settings → Guidebook Bridge) and ensure scanner IP 111.90.147.90 is permitted.`,
      );
    }
    sessionData = (await res.json()) as { success?: boolean; login_url?: string; message?: string; code?: string };
  } catch (err) {
    if (err instanceof AuthenticationBlockedError) throw err;
    throw new AuthenticationBlockedError(
      `Unable to reach Guidebook Bridge at ${sessionEndpoint}: ${err instanceof Error ? err.message : String(err)}. Ensure the Shinjiru Guidebook Bridge plugin is installed and activated.`,
    );
  }

  if (!sessionData.login_url) {
    throw new AuthenticationBlockedError("Guidebook Bridge did not return a valid login URL.");
  }

  page.setDefaultTimeout(60_000);
  page.setDefaultNavigationTimeout(60_000);

  try {
    await page.goto(sessionData.login_url, { waitUntil: "domcontentloaded", timeout: 60_000 });
  } catch {
    if (!page.url() || page.url() === "about:blank") {
      await page.goto(sessionData.login_url, { waitUntil: "commit", timeout: 60_000 });
    }
  }

  await page.waitForTimeout(1000);
  let authenticated = await isAuthenticatedAdmin(page);
  if (!authenticated) {
    await page.goto(new URL("wp-admin/", base).toString(), { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => undefined);
    authenticated = await isAuthenticatedAdmin(page);
  }

  if (!authenticated) {
    const title = (await page.title().catch(() => "")).trim();
    const bodyText = (await page.locator("body").textContent().catch(() => "")) || "";
    const finalUrl = redactUrl(page.url());
    throw new AuthenticationBlockedError(
      `Bridge magic login visited ${finalUrl} but admin dashboard was not reached (title: "${title}"). ${bodyText.slice(0, 200)}`,
    );
  }

  const authenticatedBase = wordpressBaseUrl(new URL(page.url()));
  const title = (await page.title()).replace(/\s*[‹—-]\s*WordPress\s*$/i, "").trim() || "WordPress Site";

  return {
    adminUrl: new URL("wp-admin/", authenticatedBase).toString(),
    siteBaseUrl: authenticatedBase.toString(),
    title,
  };
}

export async function authenticateWordPress(
  target: URL,
  credentials: ScanCredentials,
  pinnedAddress: string,
): Promise<AuthenticationResult> {
  const browser = await chromium.launch({
    headless: false,
    args: [
      `--host-resolver-rules=${chromiumHostResolverRule(target.hostname, pinnedAddress)}`,
      "--disable-blink-features=AutomationControlled",
      "--disable-dev-shm-usage",
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-gpu",
      "--disable-save-password-bubble",
    ],
    ignoreDefaultArgs: ["--enable-automation"],
  });
  const base = wordpressBaseUrl(target);
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    colorScheme: "light",
    locale: "en-US",
  });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    (window as unknown as { chrome?: unknown }).chrome = { runtime: {} };
  });
  await installBrowserGuards(context, { allowLoginPost: true });
  const page = await context.newPage();
  try {
    const result = credentials.apiKey
      ? await authenticateWithBridge(page, target, credentials.apiKey)
      : await loginWordPressPage(page, target, credentials);
    const storageState = await context.storageState();
    return { storageState, ...result };
  } finally {
    await context.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }
}
