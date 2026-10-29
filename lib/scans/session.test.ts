import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BROWSER_SESSION_TTL_SECONDS,
  clearSessionCookieHeader,
  readSessionToken,
  SESSION_TTL_SECONDS,
  sessionCookieHeader,
  sessionTtlSeconds,
} from "./session";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("dashboard session cookies", () => {
  it("uses strict, HTTP-only cookies and enables Secure in production", () => {
    vi.stubEnv("NODE_ENV", "production");

    const header = sessionCookieHeader("secret token");
    expect(header).toContain("guidebook_session=secret%20token");
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Strict");
    expect(header).toContain("Secure");
  });

  it("keeps remembered sessions for 30 days", () => {
    const header = sessionCookieHeader("token", true);
    expect(header).toContain(`Max-Age=${SESSION_TTL_SECONDS}`);
    expect(sessionTtlSeconds(true)).toBe(SESSION_TTL_SECONDS);
  });

  it("omits Max-Age for browser-session logins", () => {
    const header = sessionCookieHeader("token", false);
    expect(header).not.toContain("Max-Age");
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Strict");
    expect(sessionTtlSeconds(false)).toBe(BROWSER_SESSION_TTL_SECONDS);
  });

  it("clears the cookie with the same production protections", () => {
    vi.stubEnv("NODE_ENV", "production");

    const header = clearSessionCookieHeader();
    expect(header).toContain("Max-Age=0");
    expect(header).toContain("SameSite=Strict");
    expect(header).toContain("Secure");
  });

  it("reads an encoded session token from a request", () => {
    const request = new Request("https://example.test", {
      headers: { cookie: "other=value; guidebook_session=secret%20token" },
    });
    expect(readSessionToken(request)).toBe("secret token");
  });
});
