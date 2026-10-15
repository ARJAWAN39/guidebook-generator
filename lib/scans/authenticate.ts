import { chromium, type BrowserContextOptions, type Page } from "playwright";
import { installBrowserGuards } from "./browser-guards";
import { browserHeadless } from "./config";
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

    const userField = page.locator("#user_login, input[name='log'], input[type='text']").first();
    const passField = page.locator("#user_pass, input[name='pwd'], input[type='password']").first();
    const submitBtn = page.locator("#wp-submit, input[type='submit'][name='wp-submit'], button[type='submit']").first();

    if ((await userField.count()) > 0 && (await passField.count()) > 0) {
      await userField.fill(credentials.username);
      await passField.fill(credentials.password);
      if ((await submitBtn.count()) > 0) {
        await submitBtn.click({ noWaitAfter: true, timeout: 15_000 });
      } else {
        await passField.press("Enter");
      }

      await Promise.race([
        page.waitForURL(/\/wp-admin\/?/, { waitUntil: "domcontentloaded", timeout: 60_000 }),
        page.locator("#login_error, .login-error").first().waitFor({ state: "visible", timeout: 60_000 }),
        page.locator("body.wp-admin, #wpadminbar").first().waitFor({ state: "visible", timeout: 60_000 }),
      ]).catch(() => undefined);

      const loginErrorVisible = (await page.locator("#login_error, .login-error").count()) > 0;
      if (!loginErrorVisible && !(await isAuthenticatedAdmin(page))) {
        await page.goto(new URL("wp-admin/", base).toString(), { waitUntil: "domcontentloaded", timeout: 60_000 }).catch(() => undefined);
      }
    }

    await page.waitForTimeout(500);
    const authenticated = await isAuthenticatedAdmin(page);
    if (!authenticated) {
      const challenge = await page
        .locator('input[autocomplete="one-time-code"], iframe[src*="captcha"], [class*="captcha" i], [id*="two-factor" i]')
        .count();
      const loginError = await page.locator("#login_error, .login-error").first().textContent().catch(() => null);
      const title = (await page.title().catch(() => "")).trim();
      const finalUrl = redactUrl(page.url());
      throw new AuthenticationBlockedError(
        challenge
          ? "The site requires MFA, CAPTCHA, SSO, or another interactive login challenge not supported in v1"
          : loginError?.trim() || `WordPress login did not reach the admin dashboard. Final URL: ${finalUrl}${title ? `; title: ${title}` : ""}`,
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

export async function authenticateWordPress(
  target: URL,
  credentials: ScanCredentials,
  pinnedAddress: string,
): Promise<AuthenticationResult> {
  const browser = await chromium.launch({
    headless: browserHeadless(),
    args: [
      `--host-resolver-rules=${chromiumHostResolverRule(target.hostname, pinnedAddress)}`,
      "--disable-dev-shm-usage",
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-gpu",
      "--disable-save-password-bubble",
    ],
  });
  const base = wordpressBaseUrl(target);
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    colorScheme: "light",
    locale: "en-US",
  });
  await installBrowserGuards(context, { allowLoginPost: true });
  const page = await context.newPage();
  try {
    const result = await loginWordPressPage(page, target, credentials);
    const storageState = await context.storageState();
    return { storageState, ...result };
  } finally {
    await context.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }
}
