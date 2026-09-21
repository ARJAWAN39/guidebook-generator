/**
 * Guidebook markdown embeds signed S3 screenshot URLs that expire (see
 * `signedArtifactUrl`, 1h TTL). Screens served via the snapshot API get fresh
 * URLs on every GET, but the markdown did not — so figures broke ~1h after a
 * scan and sections looked text-only. This helper rewrites expired image URLs
 * in stored markdown to fresh signed URLs before serving.
 */

/** Extracts the storage key (`scans/<scanId>/screens/<file>`) from a stored artifact URL, if present. */
export function extractScreenshotKey(url: string, scanId: string): string | undefined {
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return undefined;
  }
  const marker = `scans/${scanId}/screens/`;
  const idx = path.indexOf(marker);
  if (idx === -1) return undefined;
  const key = path.slice(idx).split("?")[0].replace(/\/+$/, "");
  if (!/\.png$/i.test(key) && !/\.jpe?g$/i.test(key) && !/\.webp$/i.test(key)) return undefined;
  return key;
}

/**
 * Replaces every markdown image URL that points at one of this scan's stored
 * screenshots with the corresponding fresh URL from `keyToUrl`. URLs whose
 * key is unknown are left untouched.
 */
export function refreshGuidebookImageUrls(markdown: string, keyToUrl: Map<string, string>): string {
  if (!markdown || keyToUrl.size === 0) return markdown;
  return markdown.replace(/(\]\()(https?:[^)\s]+)(\))/g, (match, open: string, url: string, close: string) => {
    let key: string | undefined;
    try {
      const path = decodeURIComponent(new URL(url).pathname);
      const m = path.match(/scans\/[^/]+\/screens\/[^?)\s]+/);
      key = m?.[0].replace(/\/+$/, "");
    } catch {
      return match;
    }
    if (!key) return match;
    const fresh = keyToUrl.get(key);
    return fresh ? `${open}${fresh}${close}` : match;
  });
}
