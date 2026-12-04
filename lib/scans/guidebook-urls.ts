/**
 * Guidebook figures are served same-origin via
 * `/api/scans/<scanId>/screens/<key>` (see
 * `app/api/scans/[scanId]/screens/[...key]/route.ts`) instead of expiring
 * presigned object-store URLs, so figures never break after the fact.
 * Screens served via the snapshot API get same-origin URLs on every GET.
 */

/**
 * Same-origin URL serving one stored screenshot PNG/JPG/WebP. The screen
 * route authorizes every request using the dashboard's HttpOnly session
 * cookie; bearer credentials are deliberately never placed in document URLs.
 */
export function screenshotApiUrl(scanId: string, key: string): string {
  return `/api/scans/${scanId}/screens/${key}`;
}

/**
 * Pure shape check for a servable screen key (`scans/.../screens/<file>`).
 * Ownership (including keys cloned from an earlier scan) is verified against
 * the database by the route — this only rejects path traversal and
 * non-image keys.
 */
export function isServeableScreenKey(key: string): boolean {
  if (!key.startsWith("scans/")) return false;
  if (key.includes("..")) return false;
  const file = key.split("/").pop() || "";
  if (!file || file.includes("\\")) return false;
  return /\.(png|jpe?g|webp)$/i.test(file);
}

/** Extracts the storage key (`scans/<scanId>/screens/<file>`) from a stored artifact URL, if present. */
export function extractScreenshotKey(url: string, _scanId: string): string | undefined {
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return undefined;
  }
  // A same-origin figure URL has the form
  // /api/scans/<id>/screens/scans/<id>/screens/<file>; take the final
  // scans/<id>/screens/<file> segment, never the /api prefix.
  const key = path.match(/(scans\/[^/]+\/screens\/[^/?)+\s]+)$/)?.[1];
  if (!key) return undefined;
  if (!/\.png$/i.test(key) && !/\.jpe?g$/i.test(key) && !/\.webp$/i.test(key)) return undefined;
  return key;
}

/**
 * Replaces every markdown image URL that points at one of this scan's stored
 * screenshots with the corresponding fresh URL from `keyToUrl`. Both signed
 * absolute URLs (older guidebooks) and same-origin `/api/scans/...` URLs are
 * recognized. URLs whose key is unknown are left untouched.
 */
export function refreshGuidebookImageUrls(markdown: string, keyToUrl: Map<string, string>): string {
  if (!markdown || keyToUrl.size === 0) return markdown;
  return markdown.replace(/(\]\()([^)\s]+)(\))/g, (match, open: string, url: string, close: string) => {
    if (!/^(https?:)?\//i.test(url)) return match;
    let path: string;
    try {
      path = decodeURIComponent(new URL(url, "http://same-origin").pathname);
    } catch {
      return match;
    }
    const key = path.match(/(scans\/[^/]+\/screens\/[^/?)+\s]+)$/)?.[1];
    if (!key) return match;
    const fresh = keyToUrl.get(key);
    return fresh ? `${open}${fresh}${close}` : match;
  });
}
