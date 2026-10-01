import type { BrowserContext, Page, Route } from "playwright";
import { assertPublicHttpUrl } from "./security";
import { isBlockedRequest } from "./action-classifier";

/**
 * Wait for icon webfonts (dashicons, eicons, Font Awesome) so screenshots
 * don't render empty glyph boxes. Times out instead of stalling.
 */
export async function waitForIconFonts(page: Page, ms = 6000): Promise<void> {
  await page.evaluate(async (timeout) => {
    const done = document.fonts.ready.then(() => true);
    const timer = new Promise<boolean>((r) => setTimeout(() => r(false), timeout));
    await Promise.race([done, timer]);
  }, ms).catch(() => undefined);
}

const SAFE_AJAX_ACTIONS = new Set([
  "heartbeat",
  "query-attachments",
  "get-post-thumbnail-html",
  "elementor_ajax",
  "elementor_editor_get_wp_widgets",
  "elementor_get_document_data",
  "get-community-events",
]);
const checkedHosts = new Map<string, number>();

function isSafeAjaxRequest(route: Route): boolean {
  const body = route.request().postData();
  if (!body) return false;
  try {
    const params = new URLSearchParams(body);
    const action = params.get("action");
    if (action && SAFE_AJAX_ACTIONS.has(action)) return true;
    // Elementor batch actions payload: actions={"get_widgets_config":...}
    const actionsParam = params.get("actions");
    if (actionsParam) {
      const isSave = actionsParam.includes("save_builder") || actionsParam.includes("publish");
      if (!isSave) return true;
    }
    if (body.includes("action=elementor_ajax") || body.includes("elementor_post_lock")) {
      return !body.includes("save_builder");
    }
    return false;
  } catch {
    return false;
  }
}

function isSafeGatePost(route: Route): boolean {
  const body = route.request().postData() || "";
  return (
    body.includes("hwsp_motech") ||
    body.includes("password_protected_pwd") ||
    body.includes("hide_my_site")
  );
}

export async function installBrowserGuards(
  context: BrowserContext,
  options: {
    allowLoginPost: boolean;
    onBlocked?: (details: { method: string; url: string; reason: string }) => void | Promise<void>;
  },
): Promise<void> {
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = request.url();
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      await route.continue();
      return;
    }

    const resourceType = request.resourceType();

    // Stub only third-party Google text fonts (slow, not needed for icons).
    if (url.includes("fonts.googleapis.com")) {
      await route.fulfill({ status: 200, contentType: "text/css", body: "" });
      return;
    }
    if (url.includes("fonts.gstatic.com")) {
      await route.abort("blockedbyclient"); // abort, not an empty 200
      return;
    }
    // NOTE: removed the `resourceType === "font"` and use.fontawesome.com stubs.
    // Site icon fonts (dashicons, eicons, Font Awesome from CDN) load normally.

    if (resourceType === "media") {
      await route.abort("blockedbyclient");
      return;
    }

    if (request.isNavigationRequest() && new URL(url).protocol !== "https:") {
      await options.onBlocked?.({ method: request.method(), url, reason: "Authenticated browser navigation cannot downgrade from HTTPS" });
      await route.abort("blockedbyclient");
      return;
    }

    try {
      const parsed = new URL(url);
      const cacheKey = `${parsed.protocol}//${parsed.host}`;
      if (!checkedHosts.has(cacheKey)) {
        await assertPublicHttpUrl(parsed);
        checkedHosts.set(cacheKey, Date.now());
      }
    } catch (error) {
      await options.onBlocked?.({
        method: request.method(),
        url,
        reason: error instanceof Error ? error.message : "Unsafe destination",
      });
      await route.abort("blockedbyclient");
      return;
    }

    const blocked = isBlockedRequest(request.method(), url);
    if (blocked) {
      const parsed = new URL(url);
      const isLogin = parsed.pathname.endsWith("/wp-login.php");
      const isSafeAjax = parsed.pathname.endsWith("/wp-admin/admin-ajax.php") && isSafeAjaxRequest(route);
      const isGateUnlock = isSafeGatePost(route);
      if ((isLogin && options.allowLoginPost) || isSafeAjax || isGateUnlock) {
        await route.continue();
        return;
      }

      await options.onBlocked?.({ method: request.method(), url, reason: blocked.skipReason || "Mutation blocked" });
      await route.abort("blockedbyclient");
      return;
    }

    await route.continue();
  });
}
