import type { BrowserContext, Route } from "playwright";
import { assertPublicHttpUrl } from "./security";
import { isBlockedRequest } from "./action-classifier";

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
    // Fast-path static assets like fonts and media so they don't block navigation
    if (resourceType === "font" || resourceType === "media") {
      await route.continue();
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
