import { NextResponse } from "next/server";
import { createSession, getUserByUsername } from "@/lib/scans/db";
import { createAccessToken, hashAccessToken, verifyPassword } from "@/lib/scans/crypto";
import { SESSION_TTL_SECONDS, sessionCookieHeader } from "@/lib/scans/session";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const { username, password } = (await request.json()) as { username?: string; password?: string };
    if (!username || !password) {
      return NextResponse.json({ error: "Username and password are required" }, { status: 400 });
    }

    const user = await getUserByUsername(username);
    if (!user) {
      return NextResponse.json({ error: "Invalid username or password" }, { status: 401 });
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      return NextResponse.json({ error: "Invalid username or password" }, { status: 401 });
    }

    const token = createAccessToken();
    await createSession(hashAccessToken(token), user.id, SESSION_TTL_SECONDS);

    return NextResponse.json(
      { ok: true, user: { id: user.id, username: user.username } },
      {
        headers: {
          "Set-Cookie": sessionCookieHeader(token),
        },
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Login failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
