import { NextResponse } from "next/server";
import { createSession, getUserByUsername } from "@/lib/scans/db";
import { createAccessToken, hashAccessToken, verifyPassword } from "@/lib/scans/crypto";
import {
  BROWSER_SESSION_TTL_SECONDS,
  SESSION_TTL_SECONDS,
  sessionCookieHeader,
} from "@/lib/scans/session";
import { checkKeyRateLimit, checkRateLimit } from "@/lib/scans/rate-limit";
import { HttpBodyError, readJsonBody } from "@/lib/scans/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const rateLimit = checkRateLimit(request, "auth-login", 5, 15 * 60 * 1000);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many login attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }
  try {
    const { username, password, remember } = await readJsonBody<{
      username?: string;
      password?: string;
      remember?: boolean;
    }>(request, 2 * 1024);
    if (!username || !password || username.length > 64 || password.length > 256) {
      return NextResponse.json({ error: "Username and password are required" }, { status: 400 });
    }

    const userLimit = checkKeyRateLimit(
      `auth-login-user:${username.trim().toLowerCase()}`,
      10,
      15 * 60 * 1000,
    );
    if (!userLimit.allowed) {
      return NextResponse.json(
        { error: "Too many login attempts. Try again later." },
        { status: 429, headers: { "Retry-After": String(userLimit.retryAfterSeconds) } },
      );
    }

    const user = await getUserByUsername(username);
    if (!user || !user.active) {
      return NextResponse.json({ error: "Invalid username or password" }, { status: 401 });
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      return NextResponse.json({ error: "Invalid username or password" }, { status: 401 });
    }

    const persistent = remember !== false;
    const token = createAccessToken();
    await createSession(
      hashAccessToken(token),
      user.id,
      persistent ? SESSION_TTL_SECONDS : BROWSER_SESSION_TTL_SECONDS,
    );

    return NextResponse.json(
      { ok: true, user: { id: user.id, username: user.username, role: user.role } },
      {
        headers: {
          "Set-Cookie": sessionCookieHeader(token, persistent),
        },
      },
    );
  } catch (error) {
    if (error instanceof HttpBodyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Login failed", error);
    return NextResponse.json({ error: "Login failed" }, { status: 500 });
  }
}
