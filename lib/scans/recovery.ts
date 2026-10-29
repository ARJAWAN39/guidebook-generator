import { randomBytes } from "node:crypto";
import { hashPassword, verifyPassword } from "./crypto";
import {
  formatRecoveryCode,
  normalizeRecoveryCode,
  RECOVERY_CODE_ALPHABET,
  RECOVERY_CODE_LENGTH,
} from "./auth-input";

/**
 * Generates a one-time password-recovery code.
 *
 * 20 Crockford base32 characters ≈ 100 bits of entropy. The alphabet length
 * divides 256 evenly, so mapping random bytes introduces no modulo bias.
 */
export function generateRecoveryCode(): string {
  const bytes = randomBytes(RECOVERY_CODE_LENGTH);
  let raw = "";
  for (let index = 0; index < RECOVERY_CODE_LENGTH; index += 1) {
    raw += RECOVERY_CODE_ALPHABET[bytes[index] % RECOVERY_CODE_ALPHABET.length];
  }
  return formatRecoveryCode(raw);
}

export async function hashRecoveryCode(code: string): Promise<string> {
  return hashPassword(normalizeRecoveryCode(code));
}

export async function verifyRecoveryCode(code: string, storedHash?: string): Promise<boolean> {
  if (!storedHash) return false;
  const normalized = normalizeRecoveryCode(code);
  if (normalized.length !== RECOVERY_CODE_LENGTH) return false;
  return verifyPassword(normalized, storedHash);
}
