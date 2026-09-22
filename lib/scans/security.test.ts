import { describe, expect, it } from "vitest";
import { assertPublicHttpUrl, canonicalizeUrl, normalizeScanTargetUrl, normalizeSiteUrl, redactSensitiveText, redactUrl, wordpressBaseUrl } from "./security";

describe("target security", () => {
  it("requires HTTPS for credential-bearing scan targets", () => {
    expect(() => normalizeSiteUrl("http://example.com/wp-admin")).toThrow(/HTTPS/);
  });

  it.each([
    "https://127.0.0.1",
    "https://10.0.0.2",
    "https://169.254.169.254/latest/meta-data",
    "https://192.168.1.10",
  ])("rejects private or metadata address %s", async (target) => {
    await expect(assertPublicHttpUrl(target)).rejects.toThrow(/private|reserved|routable/);
  });

  it("accepts a public literal address", async () => {
    await expect(assertPublicHttpUrl("https://8.8.8.8")).resolves.toBeInstanceOf(URL);
  });

  it("derives a subdirectory WordPress base", () => {
    expect(wordpressBaseUrl(new URL("https://example.com/site/wp-admin/edit.php")).toString())
      .toBe("https://example.com/site/");
  });

  it.each([
    ["https://example.com/wp-login.php", "https://example.com/"],
    ["https://example.com/wp-admin", "https://example.com/"],
    ["https://example.com/wp-admin/", "https://example.com/"],
    ["https://example.com/", "https://example.com/"],
    ["https://example.com/blog/wp-login.php", "https://example.com/blog/"],
    ["https://example.com/shop/", "https://example.com/shop/"],
  ])("strips admin/login suffixes from scan target %s", (input, expected) => {
    expect(normalizeScanTargetUrl(new URL(input)).toString()).toBe(expected);
  });
});

describe("canonicalizeUrl", () => {
  it("removes fragments, tracking, and sensitive nonce values", () => {
    const result = canonicalizeUrl("https://EXAMPLE.com:443/page?utm_source=x&_wpnonce=secret&b=2&a=1#target");
    expect(result).toBe("https://example.com/page?a=1&b=2");
    expect(result).not.toContain("secret");
  });

  it("redacts contact links and diagnostic secrets", () => {
    expect(redactUrl("mailto:owner@example.com")).toBe("mailto:[redacted]");
    expect(redactUrl("tel:+60123456789")).toBe("tel:[redacted]");
    expect(redactSensitiveText("owner@example.com token=secret-value")).toBe("[email redacted] token=[redacted]");
  });
});
