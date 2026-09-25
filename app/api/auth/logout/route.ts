import { NextResponse } from "next/server";
import { deleteSession } from "@/lib/scans/db";
import { hashAccessToken } from "@/lib/scans/crypto";
import { clearSessionCookieHeader, readSessionToken } from "@/lib/scans/session";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const token = readSessionToken(request);
    if (token) {
      await deleteSession(hashAccessToken(token));
    }
    return NextResponse.json(
      { ok: true },
      {
        headers: {
          "Set-Cookie": clearSessionCookieHeader(),
        },
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Logout failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
