import dns from "node:dns/promises";
import net from "node:net";
import ipaddr from "ipaddr.js";

const REDACTED_QUERY_KEYS = new Set([
  "_wpnonce",
  "nonce",
  "password",
  "pass",
  "token",
  "key",
  "signature",
  "auth",
]);

export class UnsafeTargetError extends Error {
  code = "unsafe_target";
}

export interface ResolvedPublicUrl {
  url: URL;
  addresses: string[];
}

export function normalizeSiteUrl(input: string): URL {
  const url = new URL(input);
  if (url.protocol !== "https:") {
    throw new UnsafeTargetError("Only HTTPS WordPress sites can be scanned");
  }
  url.hash = "";
  return url;
}

export function wordpressBaseUrl(input: URL): URL {
  const marker = input.pathname.toLowerCase().indexOf("/wp-admin");
  const pathname = marker >= 0 ? input.pathname.slice(0, marker + 1) : "/";
  return new URL(pathname, input.origin);
}

function isPublicAddress(address: string): boolean {
  if (!net.isIP(address)) return false;
  const parsed = ipaddr.process(address);
  return parsed.range() === "unicast";
}

/** DNS with retries: a single transient lookup failure must not kill a scan. */
async function lookupWithRetry(hostname: string): Promise<Array<{ address: string }>> {
  let lastCode = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await dns.lookup(hostname, { all: true, verbatim: true });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code || "";
      lastCode = code;
      // Transient DNS only (missing records, timeouts, try-again). Anything
      // else propagates untouched.
      if (code !== "ENOTFOUND" && code !== "EAI_AGAIN" && code !== "ETIMEOUT" && code !== "ESERVFAIL") throw error;
      process.stdout.write(`[security] DNS lookup for ${hostname} failed (${code || "unknown"}), retry ${attempt + 1}/4\n`);
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
  throw new Error(
    `The site address ${hostname} is not resolving right now (last error: ${lastCode || "unknown"}) — check the domain and try the scan again later.`,
  );
}

export async function resolvePublicHttpUrl(input: string | URL): Promise<ResolvedPublicUrl> {
  const url = input instanceof URL ? new URL(input) : new URL(input);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UnsafeTargetError("Only HTTP(S) destinations are allowed");
  }
  if (url.username || url.password) {
    throw new UnsafeTargetError("Credentials embedded in URLs are not allowed");
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = net.isIP(hostname)
    ? [{ address: hostname }]
    : await lookupWithRetry(hostname);

  if (addresses.length === 0 || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new UnsafeTargetError("The destination resolves to a private, reserved, or non-routable address");
  }
  return { url, addresses: addresses.map(({ address }) => address) };
}

export async function assertPublicHttpUrl(input: string | URL): Promise<URL> {
  return (await resolvePublicHttpUrl(input)).url;
}

export function chromiumHostResolverRule(hostname: string, address: string): string {
  const cleanHost = hostname.replace(/^\[|\]$/g, "");
  const formattedAddress = address.includes(":") ? `[${address}]` : address;
  return `MAP ${cleanHost} ${formattedAddress}`;
}

export function canonicalizeUrl(input: string, base?: string): string {
  const url = new URL(input, base);
  url.hash = "";
  url.hostname = url.hostname.toLowerCase();
  if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80")) {
    url.port = "";
  }

  const kept = [...url.searchParams.entries()]
    .filter(([key]) => !REDACTED_QUERY_KEYS.has(key.toLowerCase()) && !key.toLowerCase().startsWith("utm_"))
    .sort(([a, av], [b, bv]) => a.localeCompare(b) || av.localeCompare(bv));
  url.search = "";
  for (const [key, value] of kept) url.searchParams.append(key, value);
  return url.toString();
}

export function redactUrl(input: string): string {
  try {
    const parsed = new URL(input);
    if (parsed.protocol === "mailto:") return "mailto:[redacted]";
    if (parsed.protocol === "tel:") return "tel:[redacted]";
    return canonicalizeUrl(input);
  } catch {
    return "invalid-url";
  }
}

export function redactSensitiveText(input: string): string {
  return input
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email redacted]")
    .replace(/((?:_wpnonce|nonce|password|pass|token|signature|auth)=)[^\s&]+/gi, "$1[redacted]");
}
