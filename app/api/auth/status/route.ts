import { NextResponse } from "next/server";
import { countUsers, getSessionUser } from "@/lib/scans/db";
import { hashAccessToken } from "@/lib/scans/crypto";
import { readSessionToken } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const totalUsers = await countUsers();
    const token = readSessionToken(request);
    const user = token ? await getSessionUser(hashAccessToken(token)) : null;

    return NextResponse.json({
      user: user || null,
      needsSetup: totalUsers === 0,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Authentication status unavailable";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
