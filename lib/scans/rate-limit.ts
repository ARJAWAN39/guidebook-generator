interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();
const MAX_BUCKETS = 10_000;

function firstForwardedIp(value: string | null): string | undefined {
  if (!value) return undefined;
  const parts = value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return undefined;
  // Take the rightmost proxy-appended hop unless a single proxy explicitly overwrites it.
  return parts[parts.length - 1];
}

function clientAddress(request: Request): string {
  // Only trust CF-Connecting-IP when explicitly behind Cloudflare origin-authenticated proxy.
  if (process.env.TRUST_CLOUDFLARE_IP === "true") {
    const cf = request.headers.get("cf-connecting-ip")?.trim();
    if (cf) return cf;
  }
  return (
    request.headers.get("x-real-ip")?.trim() ||
    firstForwardedIp(request.headers.get("x-forwarded-for")) ||
    "unknown"
  );
}

function pruneExpired(now: number): void {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
  while (buckets.size >= MAX_BUCKETS) {
    const oldest = buckets.keys().next().value as string | undefined;
    if (!oldest) break;
    buckets.delete(oldest);
  }
}

/**
 * IP-independent rate limit keyed directly by an explicit identifier
 * (e.g. per-username lockout across all source IPs).
 */
export function checkKeyRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): { allowed: boolean; retryAfterSeconds: number } {
  pruneExpired(now);
  const current = buckets.get(key);
  const bucket = !current || current.resetAt <= now
    ? { count: 0, resetAt: now + windowMs }
    : current;
  bucket.count += 1;
  buckets.set(key, bucket);
  return {
    allowed: bucket.count <= limit,
    retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
  };
}

export function checkRateLimit(
  request: Request,
  scope: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): { allowed: boolean; retryAfterSeconds: number } {
  return checkKeyRateLimit(`${scope}:${clientAddress(request)}`, limit, windowMs, now);
}

export function resetRateLimitsForTests(): void {
  buckets.clear();
}
