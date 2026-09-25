import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { encryptionKeySource } from "./config";

function getEncryptionKey(): Buffer {
  const source = encryptionKeySource();
  const key = /^[a-f\d]{64}$/i.test(source)
    ? Buffer.from(source, "hex")
    : Buffer.from(source, "base64");

  if (key.length !== 32) {
    throw new Error("SCAN_ENCRYPTION_KEY must be exactly 32 bytes encoded as base64 or 64 hex characters");
  }
  return key;
}
export function encryptJson(value: unknown): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from([1]), iv, tag, ciphertext]);
}

export function decryptJson<T>(payload: Buffer): T {
  if (payload[0] !== 1 || payload.length < 30) {
    throw new Error("Unsupported encrypted payload");
  }
  const iv = payload.subarray(1, 13);
  const tag = payload.subarray(13, 29);
  const ciphertext = payload.subarray(29);
  const decipher = createDecipheriv("aes-256-gcm", getEncryptionKey(), iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8")) as T;
}

export function createAccessToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashAccessToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function verifyAccessToken(token: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashAccessToken(token), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const N = 16384;
  const r = 8;
  const p = 1;
  const keyLen = 64;
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLen, { N, r, p }, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(`scrypt$${N}$${r}$${p}$${salt.toString("hex")}$${derivedKey.toString("hex")}`);
    });
  });
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (storedHash.startsWith("scrypt$")) {
    const parts = storedHash.split("$");
    if (parts.length === 6) {
      const N = parseInt(parts[1], 10);
      const r = parseInt(parts[2], 10);
      const p = parseInt(parts[3], 10);
      const salt = Buffer.from(parts[4], "hex");
      const expectedKey = Buffer.from(parts[5], "hex");
      return new Promise((resolve, reject) => {
        scrypt(password, salt, expectedKey.length, { N, r, p }, (err, derivedKey) => {
          if (err) return reject(err);
          resolve(derivedKey.length === expectedKey.length && timingSafeEqual(derivedKey, expectedKey));
        });
      });
    }
  }
  const [salt, key] = storedHash.split(":");
  if (!salt || !key) return false;
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) return reject(err);
      const keyBuffer = Buffer.from(key, "hex");
      resolve(derivedKey.length === keyBuffer.length && timingSafeEqual(derivedKey, keyBuffer));
    });
  });
}

export function shortHash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 24);
}

