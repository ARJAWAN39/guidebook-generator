import { describe, expect, it } from "vitest";
import { findCrawlerMetaLanguage } from "./copy-audit";

describe("reader-facing copy audit", () => {
  it("flags crawler and scanner language", () => {
    const findings = findCrawlerMetaLanguage(
      "The scan waits for Site Health. During this tour the figures show the saved state. This is a read-only preview; the crawler uses a temporary empty draft.",
    );
    expect(findings).toEqual(
      expect.arrayContaining([
        "crawler",
        "scan-process",
        "tour",
        "figure-meta",
        "read-only-preview",
        "temporary-draft",
      ]),
    );
  });

  it("allows ordinary operational language", () => {
    expect(
      findCrawlerMetaLanguage(
        "Review the setting, click Save Changes, and check the page in a private window. The Add User form starts empty. Subscriber accounts have read-only access to their own profile.",
      ),
    ).toEqual([]);
  });
});
