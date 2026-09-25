import { beforeEach, describe, expect, it } from "vitest";
import { createAccessToken, decryptJson, encryptJson, hashAccessToken, verifyAccessToken } from "./crypto";

describe("scan secret handling", () => {
  beforeEach(() => {
    process.env.SCAN_ENCRYPTION_KEY = "0".repeat(64);
  });

  it("round-trips encrypted JSON without plaintext in the payload", () => {
    const value = { username: "editor", password: "very-secret-password" };
    const encrypted = encryptJson(value);
    expect(encrypted.toString("utf8")).not.toContain(value.password);
    expect(decryptJson(encrypted)).toEqual(value);
  });

  it("uses a one-way capability token hash", () => {
    const token = createAccessToken();
    const hash = hashAccessToken(token);
    expect(hash).not.toContain(token);
    expect(verifyAccessToken(token, hash)).toBe(true);
    expect(verifyAccessToken(`${token}x`, hash)).toBe(false);
  });
});

describe("dashboard password hashing", () => {
  it("verifies correct passwords and rejects wrong ones without leaking the secret", async () => {
    const { hashPassword, verifyPassword } = await import("./crypto");
    const stored = hashPassword("correct-horse-123");
    expect(stored).not.toContain("correct-horse-123");
    expect(verifyPassword("correct-horse-123", stored)).toBe(true);
    expect(verifyPassword("wrong-password", stored)).toBe(false);
    expect(verifyPassword("correct-horse-123", "garbage")).toBe(false);
    // Distinct salts produce distinct hashes for the same password.
    expect(hashPassword("same-pass")).not.toBe(hashPassword("same-pass"));
  });
});
