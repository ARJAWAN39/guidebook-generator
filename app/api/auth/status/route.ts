import { NextResponse } from "next/server";
import { countUsers, getSessionUser } from "@/lib/scans/db";
import { hashAccessToken } from "@/lib/scans/crypto";
import { readSessionToken } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const token = readSessionToken(request);
    if (token) {
      const user = await getSessionUser(hashAccessToken(token));
      if (user) return NextResponse.json({ authenticated: true, username: user.username });
    }
    const needsSetup = (await countUsers()) === 0;
    return NextResponse.json({ authenticated: false, needsSetup });
  } catch {
    return NextResponse.json({ authenticated: false, needsSetup: false });
  }
}
