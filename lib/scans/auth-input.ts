/**
 * Client-safe authentication input rules.
 *
 * Kept free of Node-only imports so the same helpers are used by API routes
 * and the browser auth dialog.
 */

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 256;
export const USERNAME_PATTERN = /^[a-z0-9._-]{3,64}$/;
export const RECOVERY_CODE_LENGTH = 20;

/** Crockford base32: no I, L, O, or U, so codes are hard to mistype. */
export const RECOVERY_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Uppercases input, strips separators, and applies Crockford substitutions. */
export function normalizeRecoveryCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0");
}

/** Groups a recovery code into 5-character blocks for display. */
export function formatRecoveryCode(code: string): string {
  return normalizeRecoveryCode(code).replace(/(.{5})(?=.)/g, "$1-");
}

export function isValidRecoveryCode(code: string): boolean {
  return normalizeRecoveryCode(code).length === RECOVERY_CODE_LENGTH;
}

export function validateUsername(raw: string): string | null {
  const username = raw.trim().toLowerCase();
  if (!username) return "Username is required";
  if (!USERNAME_PATTERN.test(username)) {
    return "Username must be 3–64 characters: letters, numbers, dots, underscores, or hyphens";
  }
  return null;
}

export function validateNewPassword(raw: string): string | null {
  if (!raw) return "Password is required";
  if (raw.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  }
  if (raw.length > MAX_PASSWORD_LENGTH) {
    return `Password must be at most ${MAX_PASSWORD_LENGTH} characters`;
  }
  return null;
}
