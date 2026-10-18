import { describe, it, expect } from "vitest";
import { extractScreenshotKey, isServeableScreenKey, refreshGuidebookImageUrls, screenshotApiUrl } from "./guidebook-urls";

const SCAN = "94cc488c-0a09-4706-9e62-0b96796fcbec";
const OLD =
  `https://guidebook.six.my/guidebook-evidence/scans/${SCAN}/screens/step-1.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires=3600&X-Amz-Signature=abc`;
const FRESH = `https://guidebook.six.my/guidebook-evidence/scans/${SCAN}/screens/step-1.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=fresh`;

describe("guidebook-urls", () => {
  it("extracts the storage key from a signed artifact URL", () => {
    expect(extractScreenshotKey(OLD, SCAN)).toBe(`scans/${SCAN}/screens/step-1.png`);
    expect(extractScreenshotKey("https://example.test/wp-admin/", SCAN)).toBeUndefined();
    expect(extractScreenshotKey("not a url", SCAN)).toBeUndefined();
  });

  it("refreshes expired figure URLs while leaving other links untouched", () => {
    const markdown =
      `![Figure 1 — Login](${OLD})\n\n` +
      `[wp-admin](https://example.test/wp-admin/)\n\n` +
      `![Figure 9 — Missing](https://guidebook.six.my/guidebook-evidence/scans/${SCAN}/screens/step-9.png?X-Amz-Signature=expired)\n`;
    const out = refreshGuidebookImageUrls(
      markdown,
      new Map([[`scans/${SCAN}/screens/step-1.png`, FRESH]]),
    );
    expect(out).toContain(`![Figure 1 — Login](${FRESH})`);
    expect(out).toContain(`[wp-admin](https://example.test/wp-admin/)`);
    // Unknown keys are left untouched.
    expect(out).toContain("step-9.png?X-Amz-Signature=expired");
  });

  it("does not treat the /api/scans prefix as part of the storage key", () => {
    const key = `scans/${SCAN}/screens/step-1.png`;
    const nested = `http://localhost:3000/api/scans/${SCAN}/screens/${key}`;
    expect(extractScreenshotKey(nested, SCAN)).toBe(key);
    const fresh = `/api/scans/${SCAN}/screens/${key}`;
    expect(refreshGuidebookImageUrls(`![Figure 1 — Login](${nested})`, new Map([[key, fresh]]))).toBe(
      `![Figure 1 — Login](${fresh})`,
    );
  });

  it("returns markdown unchanged when there is nothing to refresh", () => {
    const markdown = `# Title\n\nNo images here.\n`;
    expect(refreshGuidebookImageUrls(markdown, new Map())).toBe(markdown);
  });

  it("builds same-origin screens API URLs", () => {
    expect(screenshotApiUrl(SCAN, `scans/${SCAN}/screens/step-1.png`)).toBe(
      `/api/scans/${SCAN}/screens/scans/${SCAN}/screens/step-1.png`,
    );
  });

  it("accepts only safe image keys under scans/", () => {
    expect(isServeableScreenKey(`scans/${SCAN}/screens/step-1.png`)).toBe(true);
    expect(isServeableScreenKey(`scans/old-scan/screens/a.JPG`)).toBe(true);
    expect(isServeableScreenKey(`scans/${SCAN}/screens/step-1.png?x=1`)).toBe(false);
    expect(isServeableScreenKey(`scans/${SCAN}/screens/../secret.bin`)).toBe(false);
    expect(isServeableScreenKey(`private/scans/${SCAN}/credentials.bin`)).toBe(false);
    expect(isServeableScreenKey(`scans/${SCAN}/screens/notes.txt`)).toBe(false);
    expect(isServeableScreenKey("")).toBe(false);
  });
});
