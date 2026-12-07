import type { BrowserContext, Route } from "playwright";
import { assertPublicHttpUrl } from "./security";
import { isBlockedRequest } from "./action-classifier";

// Single source lives in lib/sections/page-ready.ts (run-scan.ts already
// imports section files, so importing the other way would risk a cycle).
// Re-exported here so existing `../scans/browser-guards` importers keep working.
export { waitForIconFonts } from "../sections/page-ready";

const SAFE_AJAX_ACTIONS = new Set([
  "heartbeat",
  "query-attachments",
  "get-post-thumbnail-html",
  "elementor_editor_get_wp_widgets",
  "elementor_get_document_data",
  "get-community-events",
]);
const UNSAFE_AJAX_PATTERNS = /save_builder|autosave|save_document|"publish"|publish_post|delete_post|trash|wp_autosave/i;
const CHECKED_HOST_TTL_MS = 30_000;
const MAX_CHECKED_HOSTS = 2_000;
const ALLOWED_NON_HTTP_SCHEMES = new Set(["data:", "blob:", "about:"]);
const checkedHosts = new Map<string, number>();

export function isAllowedBrowserScheme(url: string): boolean {
  if (url.startsWith("http://") || url.startsWith("https://")) return true;
  try {
    return ALLOWED_NON_HTTP_SCHEMES.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

export function isSafeAjaxPostBody(body: string | null | undefined): boolean {
  if (!body) return false;
  try {
    const params = new URLSearchParams(body);
    const actionsParam = params.get("actions") || "";
    if (UNSAFE_AJAX_PATTERNS.test(body) || UNSAFE_AJAX_PATTERNS.test(actionsParam)) {
      return false;
    }
    const action = params.get("action");
    if (action && SAFE_AJAX_ACTIONS.has(action)) return true;
    if (action === "elementor_ajax" || actionsParam) return true;
    if (body.includes("elementor_post_lock")) return true;
    return false;
  } catch {
    return false;
  }
}

function isSafeAjaxRequest(route: Route): boolean {
  return isSafeAjaxPostBody(route.request().postData());
}

function isSafeGatePost(route: Route): boolean {
  const body = route.request().postData() || "";
  return (
    body.includes("hwsp_motech") ||
    body.includes("password_protected_pwd") ||
    body.includes("hide_my_site")
  );
}

const BLOCKED_PRE_AUTH_ADMIN_PATHS = /\/wp-admin\/(?:post|post-new|edit|edit-tags|users|user-new|user-edit|plugins|plugin-install|plugin-editor|themes|theme-install|theme-editor|options|options-general|update|update-core|media-new|upload|admin-post|tools|import|export)\.php$/i;

/**
 * During the pre-authentication step ONLY, permits same-origin WordPress login
 * form submissions even when security plugins (e.g., WPS Hide Login, Solid Security,
 * WooCommerce My Account) replace the default /wp-login.php path.
 */
export function isAllowedPreAuthPost(
  method: string,
  url: string,
  options: { isNavigationRequest: boolean; postData?: string | null },
): boolean {
  if (method.toUpperCase() !== "POST") return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const pathLower = parsed.pathname.toLowerCase();
  if (pathLower.endsWith("/wp-login.php")) return true;
  if (BLOCKED_PRE_AUTH_ADMIN_PATHS.test(pathLower)) return false;
  if (options.isNavigationRequest) return true;

  const body = options.postData || "";
  return /(?:^|&)(?:log|pwd|wp-submit|username|password|user_login)=/i.test(body);
}

const activeGuardHandlers = new WeakMap<BrowserContext, (route: Route) => Promise<void>>();

export async function installBrowserGuards(
  context: BrowserContext,
  options: {
    allowLoginPost: boolean;
    onBlocked?: (details: { method: string; url: string; reason: string }) => void | Promise<void>;
  },
): Promise<void> {
  const existing = activeGuardHandlers.get(context);
  if (existing) {
    await context.unroute("**/*", existing).catch(() => undefined);
  }

  const safeContinue = (route: Route) => route.continue().catch(() => undefined);
  const safeAbort = (route: Route) => route.abort("blockedbyclient").catch(() => undefined);
  const safeFulfill = (route: Route, res: Parameters<Route["fulfill"]>[0]) => route.fulfill(res).catch(() => undefined);

  const handler = async (route: Route) => {
    try {
    const request = route.request();
    const url = request.url();
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      if (isAllowedBrowserScheme(url)) {
        await safeContinue(route);
      } else {
        await options.onBlocked?.({ method: request.method(), url, reason: "Blocked non-HTTP(S) scheme" });
        await safeAbort(route);
      }
      return;
    }

    const resourceType = request.resourceType();

    // Stub only third-party Google text fonts (slow, not needed for icons).
    if (url.includes("fonts.googleapis.com")) {
      await safeFulfill(route, { status: 200, contentType: "text/css", body: "" });
      return;
    }
    if (url.includes("fonts.gstatic.com")) {
      await safeAbort(route); // abort, not an empty 200
      return;
    }
    // NOTE: removed the `resourceType === "font"` and use.fontawesome.com stubs.
    // Site icon fonts (dashicons, eicons, Font Awesome from CDN) load normally.

    if (resourceType === "media") {
      await safeAbort(route);
      return;
    }

    // Silent heartbeat block: WP admin polls admin-ajax every 15-60s and each
    // poll holds a connection that contends with captures. Screenshots need
    // none of it — EXCEPT Elementor editor pages, whose post-lock flow rides
    // the heartbeat channel: blocking it there hangs the boot at the loader
    // with zero tiles (measured). Aborted quietly (no finding) unlike
    // mutation blocks below.
    if (request.method() === "POST" && url.includes("/wp-admin/admin-ajax.php")) {
      const heartbeatBody = route.request().postData() || "";
      if (heartbeatBody.includes("action=heartbeat")) {
        if (UNSAFE_AJAX_PATTERNS.test(heartbeatBody)) {
          // Fulfill locally with harmless auth-check OK so zero bytes reach WordPress AND
          // Elementor never displays a "Connection Lost" dark toast in screenshots.
          await safeFulfill(route, {
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ "wp-auth-check": true, server_time: Math.floor(Date.now() / 1000) }),
          });
          return;
        }
        let frameUrl = "";
        try {
          frameUrl = route.request().frame()?.url() || "";
        } catch {
          frameUrl = "";
        }
        if (frameUrl.includes("action=elementor")) {
          await safeContinue(route);
          return;
        }
        await safeFulfill(route, {
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ "wp-auth-check": true, server_time: Math.floor(Date.now() / 1000) }),
        });
        return;
      }
    }

    // Silent third-party feed block: WordPress news/update/community feeds
    // hang dashboard renders for 10s+ on slow days (server-side WP_HTTP
    // waits) and never appear in guidebook figures. Aborted quietly (no
    // finding) unlike mutation blocks below.
    let feedHost = "";
    try {
      feedHost = new URL(url).hostname.toLowerCase();
    } catch {
      feedHost = "";
    }
    if (
      feedHost === "api.wordpress.org" ||
      feedHost.endsWith(".api.wordpress.org") ||
      feedHost === "downloads.wordpress.org" ||
      feedHost === "public-api.wordpress.com"
    ) {
      await safeAbort(route);
      return;
    }

    if (request.isNavigationRequest() && new URL(url).protocol !== "https:") {
      await options.onBlocked?.({ method: request.method(), url, reason: "Authenticated browser navigation cannot downgrade from HTTPS" });
      await safeAbort(route);
      return;
    }

    try {
      const parsed = new URL(url);
      const cacheKey = `${parsed.protocol}//${parsed.host}`;
      const now = Date.now();
      const cachedAt = checkedHosts.get(cacheKey);
      if (cachedAt === undefined || now - cachedAt > CHECKED_HOST_TTL_MS) {
        await assertPublicHttpUrl(parsed);
        if (checkedHosts.size >= MAX_CHECKED_HOSTS) checkedHosts.clear();
        checkedHosts.set(cacheKey, now);
      }
    } catch (error) {
      await options.onBlocked?.({
        method: request.method(),
        url,
        reason: error instanceof Error ? error.message : "Unsafe destination",
      });
      await safeAbort(route);
      return;
    }

    const blocked = isBlockedRequest(request.method(), url);
    if (blocked) {
      const parsed = new URL(url);
      const isLogin =
        options.allowLoginPost &&
        isAllowedPreAuthPost(request.method(), url, {
          isNavigationRequest: request.isNavigationRequest(),
          postData: route.request().postData(),
        });
      const isSafeAjax = parsed.pathname.endsWith("/wp-admin/admin-ajax.php") && isSafeAjaxRequest(route);
      const isGateUnlock = isSafeGatePost(route);
      if (isLogin || isSafeAjax || isGateUnlock) {
        await safeContinue(route);
        return;
      }

      await options.onBlocked?.({ method: request.method(), url, reason: blocked.skipReason || "Mutation blocked" });
      if (!request.isNavigationRequest() && (resourceType === "xhr" || resourceType === "fetch")) {
        // Fulfill blocked XHR/fetch mutations locally with a harmless no-op JSON stub:
        // zero bytes ever touch the client's WordPress server, AND Elementor/WP JS never
        // crashes with TypeError: Failed to fetch ("Can't Edit? Enable Safe Mode" / "Connection Lost.").
        await safeFulfill(route, {
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: {} }),
        });
        return;
      }
      await safeAbort(route);
      return;
    }

    await safeContinue(route);
    } catch {
      await safeAbort(route);
    }
  };

  activeGuardHandlers.set(context, handler);
  await context.route("**/*", handler);
}
