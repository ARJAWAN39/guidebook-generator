import { describe, expect, it } from "vitest";
import { assertPublicHttpUrl, canonicalizeUrl, normalizeSiteUrl, redactSensitiveText, redactUrl, wordpressBaseUrl } from "./security";
import { isAllowedBrowserScheme } from "./browser-guards";
import { checkKeyRateLimit, checkRateLimit, resetRateLimitsForTests } from "./rate-limit";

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

describe("browser scheme allowlist", () => {
  it("allows safe web/data schemes and blocks file/ftp/ws schemes", () => {
    expect(isAllowedBrowserScheme("https://example.com")).toBe(true);
    expect(isAllowedBrowserScheme("data:image/png;base64,AA==")).toBe(true);
    expect(isAllowedBrowserScheme("blob:https://example.com/1")).toBe(true);
    expect(isAllowedBrowserScheme("about:blank")).toBe(true);
    expect(isAllowedBrowserScheme("file:///etc/passwd")).toBe(false);
    expect(isAllowedBrowserScheme("ftp://example.com/file")).toBe(false);
    expect(isAllowedBrowserScheme("ws://127.0.0.1:6379")).toBe(false);
  });
});

describe("rate limiting hardening", () => {
  it("ignores spoofed CF-Connecting-IP headers by default and enforces IP-independent key limits", () => {
    resetRateLimitsForTests();
    const req1 = new Request("https://guidebook.six.my/api/auth/login", {
      headers: { "cf-connecting-ip": "1.1.1.1", "x-real-ip": "203.0.113.10" },
    });
    const req2 = new Request("https://guidebook.six.my/api/auth/login", {
      headers: { "cf-connecting-ip": "2.2.2.2", "x-real-ip": "203.0.113.10" },
    });
    expect(checkRateLimit(req1, "login-test", 1, 60_000, 1000).allowed).toBe(true);
    expect(checkRateLimit(req2, "login-test", 1, 60_000, 1001).allowed).toBe(false);

    expect(checkKeyRateLimit("auth-reset-user:alice", 2, 60_000, 1000).allowed).toBe(true);
    expect(checkKeyRateLimit("auth-reset-user:alice", 2, 60_000, 1001).allowed).toBe(true);
    expect(checkKeyRateLimit("auth-reset-user:alice", 2, 60_000, 1002).allowed).toBe(false);
  });
});
