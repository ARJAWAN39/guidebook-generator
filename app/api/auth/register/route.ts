import { NextResponse } from "next/server";
import { countUsers, createSession, createUser } from "@/lib/scans/db";
import { createAccessToken, hashAccessToken, hashPassword } from "@/lib/scans/crypto";
import { SESSION_TTL_SECONDS, sessionCookieHeader } from "@/lib/scans/session";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const { username, password } = (await request.json()) as { username?: string; password?: string };
    if (!username || !password || username.trim().length < 3 || password.length < 6) {
      return NextResponse.json(
        { error: "Username must be at least 3 characters and password at least 6 characters" },
        { status: 400 },
      );
    }

    const passwordHash = await hashPassword(password);
    const user = await createUser(username, passwordHash);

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
    const message = error instanceof Error ? error.message : "Registration failed";
    const isConflict = message.includes("duplicate") || message.includes("unique");
    return NextResponse.json(
      { error: isConflict ? "Username already exists" : message },
      { status: isConflict ? 409 : 500 },
    );
  }
}
