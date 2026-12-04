import type { ConnectionOptions } from "bullmq";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function databaseUrl(): string {
  return requireEnv("DATABASE_URL");
}

export function redisConnection(): ConnectionOptions {
  const parsed = new URL(requireEnv("REDIS_URL"));
  const tls = parsed.protocol === "rediss:" ? {} : undefined;

  return {
    host: parsed.hostname,
    port: Number(parsed.port || (tls ? 6380 : 6379)),
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    tls,
    maxRetriesPerRequest: null,
  };
}

export function objectStorageConfig() {
  return {
    endpoint: process.env.S3_ENDPOINT || undefined,
    publicEndpoint: process.env.S3_PUBLIC_ENDPOINT || process.env.S3_ENDPOINT || undefined,
    region: process.env.S3_REGION || "us-east-1",
    bucket: requireEnv("S3_BUCKET"),
    accessKeyId: requireEnv("S3_ACCESS_KEY_ID"),
    secretAccessKey: requireEnv("S3_SECRET_ACCESS_KEY"),
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
  };
}

export function encryptionKeySource(): string {
  return requireEnv("SCAN_ENCRYPTION_KEY");
}

export function workerConcurrency(): number {
  const parsed = Number(process.env.SCAN_WORKER_CONCURRENCY || "1");
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 10 ? parsed : 1;
}

/**
 * Headed demo mode: HEADED=1 shows the real Chromium window so a run can be
 * watched live (run the worker on a machine with a display, pointed at the
 * staging queue). Default stays headless — the VPS has no display.
 */
export function browserHeadless(): boolean {
  const val = process.env.HEADED?.toLowerCase()?.trim();
  return val !== "1" && val !== "true" && val !== "yes" && val !== "on";
}

/**
 * The scan runs exactly one browser with one tab: every step navigates the
 * same page in place, so the Elementor session, the login and the capture
 * all share one renderer. There is deliberately no concurrency setting —
 * two browsers would double the memory peak on a shared host.
 */

export const SCAN_QUEUE_NAME = "wordpress-evidence-scans";
