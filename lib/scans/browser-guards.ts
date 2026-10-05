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

    // Silent heartbeat block: WP admin polls admin-ajax every 15-60s and each
    // poll holds a connection that contends with captures. Screenshots need
    // none of it — EXCEPT Elementor editor pages, whose post-lock flow rides
    // the heartbeat channel: blocking it there hangs the boot at the loader
    // with zero tiles (measured). Aborted quietly (no finding) unlike
    // mutation blocks below.
    if (request.method() === "POST" && url.includes("/wp-admin/admin-ajax.php")) {
      const heartbeatBody = route.request().postData() || "";
      if (heartbeatBody.includes("action=heartbeat")) {
        let frameUrl = "";
        try {
          frameUrl = route.request().frame()?.url() || "";
        } catch {
          frameUrl = "";
        }
        if (frameUrl.includes("action=elementor")) {
          await route.continue();
          return;
        }
        await route.abort("blockedbyclient");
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
