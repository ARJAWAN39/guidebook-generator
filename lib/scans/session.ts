import { getScanOwnerId, getSessionUser, type DashboardUser } from "./db";
import { hashAccessToken } from "./crypto";
import { hasCapability } from "./rbac";

export const SESSION_COOKIE = "guidebook_session";
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days when "remember me" is on
export const BROWSER_SESSION_TTL_SECONDS = 24 * 60 * 60; // 24 hours for browser-session logins

export function readSessionToken(request: Request): string | undefined {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === SESSION_COOKIE) {
      const value = decodeURIComponent(part.slice(idx + 1).trim());
      if (value) return value;
    }
  }
  return undefined;
}

/**
 * Builds the dashboard session cookie.
 *
 * `remember` keeps the existing 30-day persistent cookie. Without it the cookie
 * is a browser-session cookie (no Max-Age/Expires) and the server-side session
 * is capped at 24 hours, so a browser that does preserve the cookie across
 * restarts still cannot extend the session.
 */
export function sessionCookieHeader(token: string, remember = true): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const maxAge = remember ? `; Max-Age=${SESSION_TTL_SECONDS}` : "";
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict${maxAge}${secure}`;
}

export function clearSessionCookieHeader(): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

export function sessionTtlSeconds(remember: boolean): number {
  return remember ? SESSION_TTL_SECONDS : BROWSER_SESSION_TTL_SECONDS;
}

export async function getRequestUser(request: Request): Promise<DashboardUser | undefined> {
  const token = readSessionToken(request);
  if (!token) return undefined;
  try {
    return await getSessionUser(hashAccessToken(token));
  } catch {
    return undefined;
  }
}

export async function ownsScan(request: Request, scanId: string): Promise<boolean> {
  try {
    const user = await getRequestUser(request);
    if (!user) return false;
    if (hasCapability(user, "scan.read.all")) return true;
    return (await getScanOwnerId(scanId)) === user.id;
  } catch {
    return false;
  }
}
