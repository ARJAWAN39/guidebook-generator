import { NextResponse } from "next/server";
import { createSession, getUserByUsername } from "@/lib/scans/db";
import { createAccessToken, hashAccessToken, verifyPassword } from "@/lib/scans/crypto";
import { SESSION_TTL_SECONDS, sessionCookieHeader } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const username = typeof (body as Record<string, unknown>).username === "string"
    ? ((body as Record<string, string>).username || "").trim()
    : "";
  const password = typeof (body as Record<string, unknown>).password === "string"
    ? (body as Record<string, string>).password || ""
    : "";
  if (!username || !password) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  try {
    const user = await getUserByUsername(username);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
    }
    const token = createAccessToken();
    await createSession(hashAccessToken(token), user.id, new Date(Date.now() + SESSION_TTL_SECONDS * 1_000));
    const response = NextResponse.json({ username: user.username });
    response.headers.set("Set-Cookie", sessionCookieHeader(token));
    return response;
  } catch {
    return NextResponse.json({ error: "Login is temporarily unavailable" }, { status: 503 });
  }
}
