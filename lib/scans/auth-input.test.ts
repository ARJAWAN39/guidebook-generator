import { describe, expect, it } from "vitest";
import {
  formatRecoveryCode,
  isValidRecoveryCode,
  normalizeRecoveryCode,
  validateNewPassword,
  validateUsername,
} from "./auth-input";
import { generateRecoveryCode, hashRecoveryCode, verifyRecoveryCode } from "./recovery";

describe("recovery code formatting", () => {
  it("normalizes lowercase, separators, and ambiguous characters", () => {
    expect(normalizeRecoveryCode("ab-cd ef_gh")).toBe("ABCDEFGH");
    expect(normalizeRecoveryCode("IL0O")).toBe("1100");
  });

  it("groups a code into 5-character blocks", () => {
    expect(formatRecoveryCode("0123456789abcdefghjk")).toBe("01234-56789-ABCDE-FGHJK");
  });

  it("only accepts a full-length code", () => {
    expect(isValidRecoveryCode("01234-56789-ABCDE-FGHJK")).toBe(true);
    expect(isValidRecoveryCode("01234")).toBe(false);
  });
});

describe("generated recovery codes", () => {
  it("are full length, formatted, and unique", () => {
    const first = generateRecoveryCode();
    const second = generateRecoveryCode();
    expect(isValidRecoveryCode(first)).toBe(true);
    expect(first).toMatch(/^[0-9A-Z]{5}(-[0-9A-Z]{5}){3}$/);
    expect(first).not.toBe(second);
  });

  it("hash and verify with case and separator tolerance", async () => {
    const code = generateRecoveryCode();
    const hash = await hashRecoveryCode(code);

    expect(await verifyRecoveryCode(code.toLowerCase().replace(/-/g, " "), hash)).toBe(true);
    expect(await verifyRecoveryCode(generateRecoveryCode(), hash)).toBe(false);
    expect(await verifyRecoveryCode(code)).toBe(false);
  });
});

describe("credential validation", () => {
  it("accepts valid usernames and rejects unsafe ones", () => {
    expect(validateUsername("owner-1")).toBeNull();
    expect(validateUsername("ab")).not.toBeNull();
    expect(validateUsername("bad name")).not.toBeNull();
    expect(validateUsername("UPPER")).toBeNull();
  });

  it("requires a 12-character minimum password", () => {
    expect(validateNewPassword("short")).toMatch(/at least 12/);
    expect(validateNewPassword("long-enough-password")).toBeNull();
    expect(validateNewPassword("x".repeat(257))).toMatch(/at most 256/);
  });
});
