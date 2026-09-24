import { describe, expect, it } from "vitest";
import { classifyHref, isBlockedRequest } from "./action-classifier";

const origin = "https://example.com";

describe("classifyHref", () => {
  it("allows read-only admin editors", () => {
    expect(classifyHref("https://example.com/wp-admin/post.php?post=42&action=edit", "Edit", origin).classification)
      .toBe("safe_editor_open");
  });

  it("blocks nonce-bearing delete links", () => {
    const result = classifyHref(
      "https://example.com/wp-admin/post.php?post=42&action=trash&_wpnonce=secret",
      "Trash",
      origin,
    );
    expect(result.classification).toBe("blocked_mutation");
    expect(result.skipReason).toContain("trash");
  });

  it("blocks logout", () => {
    expect(classifyHref("/wp-login.php?action=logout", "Log Out", origin).classification).toBe("blocked_auth");
  });

  it("blocks unknown admin actions by default", () => {
    const result = classifyHref("/wp-admin/admin.php?page=vendor&action=sync", "Run sync", origin);
    expect(result.classification).toBe("blocked_mutation");
    expect(result.skipReason).toContain("blocked by default");
  });

  it("separates external and non-http links", () => {
    expect(classifyHref("https://wordpress.org", "WordPress", origin).classification).toBe("external_navigation");
    expect(classifyHref("mailto:owner@example.com", "Email", origin).classification).toBe("non_http");
  });
});

describe("isBlockedRequest", () => {
  it("blocks mutation methods and arbitrary POST requests", () => {
    expect(isBlockedRequest("PATCH", "https://example.com/wp-json/wp/v2/pages/1")?.classification).toBe("blocked_mutation");
    expect(isBlockedRequest("POST", "https://example.com/wp-admin/options.php")?.classification).toBe("blocked_mutation");
  });

  it("allows GET requests", () => {
    expect(isBlockedRequest("GET", "https://example.com/wp-admin/edit.php")).toBeNull();
  });

  it("never opens WordPress code file editors, even for viewing", () => {
    for (const page of ["plugin-editor.php", "theme-editor.php"]) {
      for (const method of ["GET", "POST"]) {
        const blocked = isBlockedRequest(method, `https://example.com/wp-admin/${page}`);
        expect(blocked?.classification).toBe("blocked_mutation");
        expect(blocked?.skipReason).toMatch(/wp-config\.php/i);
      }
    }
    // Unrelated admin screens stay allowed.
    expect(isBlockedRequest("GET", "https://example.com/wp-admin/plugin-install.php")).toBeNull();
  });
});
