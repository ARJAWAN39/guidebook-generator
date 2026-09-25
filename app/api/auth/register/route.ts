import { NextResponse } from "next/server";
import { countUsers, createSession, createUser } from "@/lib/scans/db";
import { createAccessToken, hashAccessToken, hashPassword } from "@/lib/scans/crypto";
import { SESSION_TTL_SECONDS, sessionCookieHeader } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function invalid(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return invalid("Invalid request body");
  }
  const username = typeof (body as Record<string, unknown>).username === "string"
    ? ((body as Record<string, string>).username || "").trim()
    : "";
  const password = typeof (body as Record<string, unknown>).password === "string"
    ? (body as Record<string, string>).password || ""
    : "";
  if (!/^[A-Za-z0-9@._-]{1,64}$/.test(username)) {
    return invalid("Username must be 1–64 characters (letters, numbers, @ . _ -)");
  }
  if (password.length < 8 || password.length > 1_024) {
    return invalid("Password must be 8–1024 characters");
  }

  try {
    // First account bootstraps the dashboard; afterwards registration closes.
    if ((await countUsers()) > 0) {
      return NextResponse.json({ error: "Registration is closed" }, { status: 403 });
    }
    const user = await createUser(username, hashPassword(password));
    const token = createAccessToken();
    await createSession(hashAccessToken(token), user.id, new Date(Date.now() + SESSION_TTL_SECONDS * 1_000));
    const response = NextResponse.json({ username: user.username });
    response.headers.set("Set-Cookie", sessionCookieHeader(token));
    return response;
  } catch (error) {
    if (error instanceof Error && /duplicate|unique/i.test(error.message)) {
      return NextResponse.json({ error: "Registration is closed" }, { status: 403 });
    }
    return NextResponse.json({ error: "Registration is temporarily unavailable" }, { status: 503 });
  }
}
