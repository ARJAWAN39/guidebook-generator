import { NextResponse } from "next/server";
import { countUsers, createInitialUser, createSession } from "@/lib/scans/db";
import { createAccessToken, hashAccessToken, hashPassword } from "@/lib/scans/crypto";
import {
  BROWSER_SESSION_TTL_SECONDS,
  SESSION_TTL_SECONDS,
  sessionCookieHeader,
} from "@/lib/scans/session";
import { checkRateLimit } from "@/lib/scans/rate-limit";
import { HttpBodyError, readJsonBody } from "@/lib/scans/http";
import { generateRecoveryCode, hashRecoveryCode } from "@/lib/scans/recovery";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, USERNAME_PATTERN } from "@/lib/scans/auth-input";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const rateLimit = checkRateLimit(request, "auth-register", 5, 60 * 60 * 1000);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many registration attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }
  try {
    const { username, password, remember } = await readJsonBody<{
      username?: string;
      password?: string;
      remember?: boolean;
    }>(request, 2 * 1024);
    const normalizedUsername = username?.trim().toLowerCase() || "";
    if (
      !USERNAME_PATTERN.test(normalizedUsername) ||
      !password ||
      password.length < MIN_PASSWORD_LENGTH ||
      password.length > MAX_PASSWORD_LENGTH
    ) {
      return NextResponse.json(
        {
          error:
            "Username must be 3–64 letters, numbers, dots, underscores, or hyphens; password must be 12–256 characters",
        },
        { status: 400 },
      );
    }

    // This deployment is intentionally single-owner. Registration exists only
    // to bootstrap the first account and must close immediately afterwards.
    if (await countUsers() > 0) {
      return NextResponse.json({ error: "Registration is closed" }, { status: 403 });
    }

    const recoveryCode = generateRecoveryCode();
    const [passwordHash, recoveryCodeHash] = await Promise.all([
      hashPassword(password),
      hashRecoveryCode(recoveryCode),
    ]);
    const user = await createInitialUser(normalizedUsername, passwordHash, recoveryCodeHash);

    const persistent = remember !== false;
    const token = createAccessToken();
    await createSession(
      hashAccessToken(token),
      user.id,
      persistent ? SESSION_TTL_SECONDS : BROWSER_SESSION_TTL_SECONDS,
    );

    return NextResponse.json(
      { ok: true, user: { id: user.id, username: user.username, role: user.role }, recoveryCode },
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
    const message = error instanceof Error ? error.message : "Registration failed";
    const isConflict = message.includes("duplicate") || message.includes("unique") || message.includes("registration_closed");
    return NextResponse.json(
      { error: isConflict ? "Registration is closed" : "Registration failed" },
      { status: isConflict ? 409 : 500 },
    );
  }
}
