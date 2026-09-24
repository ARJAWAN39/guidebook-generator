import type { ActionClassification } from "./types";

const MUTATION_TERMS = [
  "activate",
  "deactivate",
  "delete",
  "duplicate",
  "install",
  "logout",
  "publish",
  "purge",
  "remove",
  "reset",
  "restore",
  "save",
  "send",
  "submit",
  "trash",
  "uninstall",
  "update",
  "upgrade",
  "upload",
];

const MUTATION_PATHS = [
  "/wp-admin/update.php",
  "/wp-admin/update-core.php",
  "/wp-admin/plugin-install.php",
  "/wp-admin/theme-install.php",
  "/wp-admin/media-new.php",
];
const SAFE_ADMIN_ACTIONS = new Set(["edit", "elementor", "preview", "view"]);

export interface ClassifiedAction {
  classification: ActionClassification;
  skipReason?: string;
}

export function classifyHref(href: string, label: string, siteOrigin: string): ClassifiedAction {
  let url: URL;
  try {
    url = new URL(href, siteOrigin);
  } catch {
    return { classification: "invalid", skipReason: "Invalid URL" };
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    return { classification: "non_http", skipReason: `Protocol ${url.protocol} is recorded but not opened` };
  }

  const normalizedLabel = label.trim().toLowerCase();
  const action = (url.searchParams.get("action") || "").toLowerCase();
  const action2 = (url.searchParams.get("action2") || "").toLowerCase();
  const path = url.pathname.toLowerCase();
  const hasNonce = [...url.searchParams.keys()].some((key) => key.toLowerCase().includes("nonce"));
  const mutationTerm = MUTATION_TERMS.find(
    (term) => action === term || action2 === term || normalizedLabel === term || normalizedLabel.startsWith(`${term} `),
  );
  const mutationPath = MUTATION_PATHS.some((candidate) => path.endsWith(candidate));

  if (path.endsWith("/wp-login.php") && action === "logout") {
    return { classification: "blocked_auth", skipReason: "Logout would invalidate the scan session" };
  }
  if (mutationTerm || mutationPath || (hasNonce && action !== "edit")) {
    return {
      classification: "blocked_mutation",
      skipReason: mutationTerm
        ? `Potentially state-changing “${mutationTerm}” action`
        : "Nonce-bearing or mutation endpoint",
    };
  }
  if (path.includes("/wp-admin/") && action && !SAFE_ADMIN_ACTIONS.has(action)) {
    return {
      classification: "blocked_mutation",
      skipReason: `Unrecognized admin action “${action}” is blocked by default`,
    };
  }
  if (url.origin !== siteOrigin) return { classification: "external_navigation" };
  if (path.includes("/wp-admin/") && (action === "edit" || path.endsWith("/post-new.php"))) {
    return { classification: "safe_editor_open" };
  }
  return { classification: "safe_navigation" };
}

export function isBlockedRequest(method: string, url: string): ClassifiedAction | null {
  const upperMethod = method.toUpperCase();
  let pathname = "";
  try {
    pathname = new URL(url).pathname.toLowerCase();
  } catch {
    return null;
  }
  // WordPress code file editors are never opened — not even for viewing.
  // wp-config.php has no admin UI, but these editors reach the same class of
  // site code files, so the whole category stays off limits in every scan.
  if (pathname.endsWith("/plugin-editor.php") || pathname.endsWith("/theme-editor.php")) {
    return { classification: "blocked_mutation", skipReason: "WordPress code file editors are disabled: wp-config.php and site code must never be touched" };
  }
  if (["PUT", "PATCH", "DELETE"].includes(upperMethod)) {
    return { classification: "blocked_mutation", skipReason: `${upperMethod} requests are disabled in read-only mode` };
  }
  if (upperMethod !== "POST") return null;

  if (pathname.endsWith("/wp-login.php")) return null;
  if (pathname.endsWith("/wp-admin/admin-ajax.php")) {
    return { classification: "blocked_mutation", skipReason: "Unapproved WordPress AJAX POST blocked" };
  }
  return { classification: "blocked_mutation", skipReason: "POST request blocked in read-only mode" };
}
