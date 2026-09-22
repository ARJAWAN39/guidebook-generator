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

/**
 * Normalizes a user-supplied scan target to the public site root.
 * Users routinely paste the login/admin address (the scan form even used
 * to suggest it), which would otherwise poison every frontend URL in the
 * plan, screenshots, and guidebook with wp-login.php/wp-admin paths.
 */
export function normalizeScanTargetUrl(input: URL): URL {
  const url = new URL(input.toString());
  url.pathname = url.pathname.replace(/\/(wp-login\.php|wp-admin\/?)?$/, "/");
  url.hash = "";
  return url;
}

function isPublicAddress(address: string): boolean {
  if (!net.isIP(address)) return false;
  const parsed = ipaddr.process(address);
  return parsed.range() === "unicast";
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
    : await dns.lookup(hostname, { all: true, verbatim: true });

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
