import { getScanSnapshot } from "./db";
import { refreshGuidebookImageUrls, screenshotApiUrl } from "./guidebook-urls";
import type { ScanSnapshot } from "./types";

export {
  TERMINAL_SCAN_STATUSES,
  isTerminalScanStatus,
  isValidUuid,
  safeNextPath,
  defaultHomePath,
  parseScanErrorMessage,
  type ParsedMissingItem,
  type ParsedScanError,
} from "./snapshot-helpers";

/**
 * Loads a scan snapshot and resolves internal MinIO/storage keys into same-origin
 * screenshot API routes while stripping raw storage keys from the returned payload.
 */
export async function getHydratedScanSnapshot(scanId: string): Promise<ScanSnapshot | undefined> {
  const snapshot = await getScanSnapshot(scanId);
  if (!snapshot) return undefined;

  const keyToUrl = new Map<string, string>();
  const apiUrl = (key: string): string => screenshotApiUrl(scanId, key);

  snapshot.screens = snapshot.screens.map((screen) => {
    const screenshotKey = typeof screen.metadata.screenshotKey === "string" ? screen.metadata.screenshotKey : undefined;
    const fullPageKey = typeof screen.metadata.fullPageKey === "string" ? screen.metadata.fullPageKey : undefined;
    const metadata = { ...screen.metadata };
    delete metadata.screenshotKey;
    delete metadata.fullPageKey;
    const screenshotUrl = screenshotKey ? apiUrl(screenshotKey) : undefined;
    const fullPageScreenshotUrl = fullPageKey ? apiUrl(fullPageKey) : undefined;
    if (screenshotKey && screenshotUrl) keyToUrl.set(screenshotKey, screenshotUrl);
    if (fullPageKey && fullPageScreenshotUrl) keyToUrl.set(fullPageKey, fullPageScreenshotUrl);
    return {
      ...screen,
      metadata,
      screenshotUrl,
      fullPageScreenshotUrl,
    };
  });

  if (snapshot.guidebook?.markdown) {
    const unknownKeys = new Set<string>();
    const imageUrlPattern = /\]\(https?:[^)\s]+\)/g;
    let m: RegExpExecArray | null;
    while ((m = imageUrlPattern.exec(snapshot.guidebook.markdown)) !== null) {
      const url = m[0].slice(2, -1);
      let key: string | undefined;
      try {
        const path = decodeURIComponent(new URL(url).pathname);
        key = path.match(/scans\/[^/]+\/screens\/[^?)\s]+/)?.[0].replace(/\/+$/, "");
      } catch {
        key = undefined;
      }
      if (key && !keyToUrl.has(key)) unknownKeys.add(key);
    }
    for (const key of unknownKeys) keyToUrl.set(key, apiUrl(key));
    snapshot.guidebook = {
      ...snapshot.guidebook,
      markdown: refreshGuidebookImageUrls(snapshot.guidebook.markdown, keyToUrl),
    };
  }

  return snapshot;
}
