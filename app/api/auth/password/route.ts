import { NextResponse } from "next/server";
import { getUserByUsername, recordAuditEvent, updatePassword } from "@/lib/scans/db";
import { hashAccessToken, hashPassword, verifyPassword } from "@/lib/scans/crypto";
import { getRequestUser, readSessionToken } from "@/lib/scans/session";
import { checkRateLimit } from "@/lib/scans/rate-limit";
import { HttpBodyError, readJsonBody } from "@/lib/scans/http";
import { validateNewPassword } from "@/lib/scans/auth-input";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const authUser = await getRequestUser(request);
  if (!authUser) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const rateLimit = checkRateLimit(request, "auth-password", 5, 15 * 60 * 1000);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many password changes. Try again later." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }

  try {
    const { currentPassword, newPassword } = await readJsonBody<{
      currentPassword?: string;
      newPassword?: string;
    }>(request, 4 * 1024);

    if (!currentPassword) {
      return NextResponse.json({ error: "Current password is required" }, { status: 400 });
    }

    const passwordError = validateNewPassword(newPassword || "");
    if (passwordError) {
      return NextResponse.json({ error: passwordError }, { status: 400 });
    }
    if (currentPassword === newPassword) {
      return NextResponse.json(
        { error: "New password must be different from the current password" },
        { status: 400 },
      );
    }

    const record = await getUserByUsername(authUser.username);
    if (!record || !(await verifyPassword(currentPassword, record.passwordHash))) {
      return NextResponse.json({ error: "Current password is incorrect" }, { status: 401 });
    }

    const passwordHash = await hashPassword(newPassword!);
    const sessionToken = readSessionToken(request);
    await updatePassword(authUser.id, passwordHash, {
      keepSessionTokenHash: sessionToken ? hashAccessToken(sessionToken) : undefined,
    });
    await recordAuditEvent({
      actor: authUser,
      action: "auth.password_changed",
      targetType: "user",
      targetId: authUser.id,
      metadata: { username: authUser.username, otherSessionsRevoked: true },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof HttpBodyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Password change failed", error);
    return NextResponse.json({ error: "Password change failed" }, { status: 500 });
  }
}
