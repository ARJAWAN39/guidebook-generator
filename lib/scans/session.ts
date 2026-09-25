export const SESSION_COOKIE = "guidebook_session";
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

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

export function sessionCookieHeader(token: string): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`;
}

export function clearSessionCookieHeader(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

import { getScanOwnerId, getSessionUser, type DashboardUser } from "./db";
import { hashAccessToken } from "./crypto";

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
    return (await getScanOwnerId(scanId)) === user.id;
  } catch {
    return false;
  }
}
