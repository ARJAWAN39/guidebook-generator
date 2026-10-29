import { NextResponse } from "next/server";
import { listPublicPresets } from "@/lib/presets";
import { getRequestUser } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Preset metadata for the scan form. Passwords stay on the server; the client
 * only learns which presets exist and whether stored credentials are ready.
 */
export async function GET(request: Request) {
  try {
    const user = await getRequestUser(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.json(
      { presets: listPublicPresets() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "Preset service is temporarily unavailable" },
      { status: 503 },
    );
  }
}
