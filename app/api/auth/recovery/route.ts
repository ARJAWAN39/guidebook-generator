import { NextResponse } from "next/server";
import { setRecoveryCode } from "@/lib/scans/db";
import { getRequestUser } from "@/lib/scans/session";
import { checkRateLimit } from "@/lib/scans/rate-limit";
import { generateRecoveryCode, hashRecoveryCode } from "@/lib/scans/recovery";

export const runtime = "nodejs";

/**
 * Issues a replacement recovery code for the signed-in account. This covers
 * accounts created before recovery codes existed and users who lost their code.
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
    const recoveryCode = generateRecoveryCode();
    await setRecoveryCode(authUser.id, await hashRecoveryCode(recoveryCode));
    return NextResponse.json({ ok: true, recoveryCode });
  } catch (error) {
    console.error("Recovery code generation failed", error);
    return NextResponse.json({ error: "Recovery code generation failed" }, { status: 500 });
  }
}
