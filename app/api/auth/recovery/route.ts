import { NextResponse } from "next/server";
import { getUserByUsername, recordAuditEvent, setRecoveryCode } from "@/lib/scans/db";
import { verifyPassword } from "@/lib/scans/crypto";
import { getRequestUser } from "@/lib/scans/session";
import { checkRateLimit } from "@/lib/scans/rate-limit";
import { HttpBodyError, readJsonBody } from "@/lib/scans/http";
import { generateRecoveryCode, hashRecoveryCode } from "@/lib/scans/recovery";

export const runtime = "nodejs";

/**
 * Issues a replacement recovery code for the signed-in account.
 * Requires current password re-authentication so an unattended session
 * cannot silently mint a takeover recovery key.
 */
export async function POST(request: Request) {
  const authUser = await getRequestUser(request);
  if (!authUser) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const rateLimit = checkRateLimit(request, "auth-recovery", 5, 60 * 60 * 1000);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many recovery codes requested. Try again later." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }

  try {
    const { currentPassword } = await readJsonBody<{ currentPassword?: string }>(request, 2 * 1024);
    if (!currentPassword) {
      return NextResponse.json(
        { error: "Enter your current password to rotate your recovery key" },
        { status: 400 },
      );
    }

    const record = await getUserByUsername(authUser.username);
    if (!record || !(await verifyPassword(currentPassword, record.passwordHash))) {
      return NextResponse.json({ error: "Current password is incorrect" }, { status: 401 });
    }

    const recoveryCode = generateRecoveryCode();
    await setRecoveryCode(authUser.id, await hashRecoveryCode(recoveryCode));
    await recordAuditEvent({
      actor: authUser,
      action: "auth.recovery_rotated",
      targetType: "user",
      targetId: authUser.id,
      metadata: { username: authUser.username },
    });
    return NextResponse.json({ ok: true, recoveryCode });
  } catch (error) {
    if (error instanceof HttpBodyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Recovery code generation failed", error);
    return NextResponse.json({ error: "Recovery code generation failed" }, { status: 500 });
  }
}
