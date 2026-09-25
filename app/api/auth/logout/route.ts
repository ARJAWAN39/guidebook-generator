import { NextResponse } from "next/server";
import { deleteSession } from "@/lib/scans/db";
import { hashAccessToken } from "@/lib/scans/crypto";
import { clearSessionCookieHeader, readSessionToken } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const token = readSessionToken(request);
    if (token) await deleteSession(hashAccessToken(token));
  } catch {
    // Logging out must always succeed client-side.
  }
  const response = NextResponse.json({ success: true });
  response.headers.set("Set-Cookie", clearSessionCookieHeader());
  return response;
}
