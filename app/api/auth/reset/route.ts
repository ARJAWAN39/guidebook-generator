import { NextResponse } from "next/server";
import { createSession, getUserForReset, recordAuditEvent, updatePassword } from "@/lib/scans/db";
import { createAccessToken, hashAccessToken, hashPassword } from "@/lib/scans/crypto";
import {
  BROWSER_SESSION_TTL_SECONDS,
  SESSION_TTL_SECONDS,
  sessionCookieHeader,
} from "@/lib/scans/session";
import { checkKeyRateLimit, checkRateLimit } from "@/lib/scans/rate-limit";
import { HttpBodyError, readJsonBody } from "@/lib/scans/http";
import { generateRecoveryCode, hashRecoveryCode, verifyRecoveryCode } from "@/lib/scans/recovery";
import { validateNewPassword } from "@/lib/scans/auth-input";

export const runtime = "nodejs";

const INVALID_RESET = "Invalid username or recovery code";

export async function POST(request: Request) {
  const rateLimit = checkRateLimit(request, "auth-reset", 5, 15 * 60 * 1000);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many reset attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }

  try {
    const { username, recoveryCode, newPassword, remember } = await readJsonBody<{
      username?: string;
      recoveryCode?: string;
      newPassword?: string;
      remember?: boolean;
    }>(request, 4 * 1024);

    if (!username || !recoveryCode) {
      return NextResponse.json({ error: INVALID_RESET }, { status: 401 });
    }

    // Per-username throttle on top of the per-IP limit so a single account
    // cannot be brute-forced from many source addresses in one window.
    const usernameLimit = checkKeyRateLimit(
      `auth-reset-user:${username.trim().toLowerCase()}`,
      5,
      60 * 60 * 1000,
    );
    if (!usernameLimit.allowed) {
      return NextResponse.json(
        { error: "Too many reset attempts. Try again later." },
        { status: 429, headers: { "Retry-After": String(usernameLimit.retryAfterSeconds) } },
      );
    }

    const passwordError = validateNewPassword(newPassword || "");
    if (passwordError) {
      return NextResponse.json({ error: passwordError }, { status: 400 });
    }

    const user = await getUserForReset(username);
    const codeValid = await verifyRecoveryCode(recoveryCode, user?.recoveryCodeHash);
    if (!user || !user.active || !codeValid) {
      return NextResponse.json({ error: INVALID_RESET }, { status: 401 });
    }

    const nextRecoveryCode = generateRecoveryCode();
    const [passwordHash, recoveryCodeHash] = await Promise.all([
      hashPassword(newPassword!),
      hashRecoveryCode(nextRecoveryCode),
    ]);

    // Revokes every existing session, including the one performing the reset.
    await updatePassword(user.id, passwordHash, { recoveryCodeHash });

    const persistent = remember !== false;
    const token = createAccessToken();
    await createSession(
      hashAccessToken(token),
      user.id,
      persistent ? SESSION_TTL_SECONDS : BROWSER_SESSION_TTL_SECONDS,
    );
    await recordAuditEvent({
      actor: { id: user.id, username: user.username, role: user.role },
      action: "auth.password_reset",
      targetType: "user",
      targetId: user.id,
      metadata: { username: user.username, allSessionsRevoked: true },
    });

    return NextResponse.json(
      { ok: true, user: { id: user.id, username: user.username, role: user.role }, recoveryCode: nextRecoveryCode },
      { headers: { "Set-Cookie": sessionCookieHeader(token, persistent) } },
    );
  } catch (error) {
    if (error instanceof HttpBodyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Password reset failed", error);
    return NextResponse.json({ error: "Password reset failed" }, { status: 500 });
  }
}
