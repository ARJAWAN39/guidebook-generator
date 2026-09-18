import { NextResponse } from "next/server";
import { assertScanAccess, getFullScanManifest } from "@/lib/scans/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  try {
    await assertScanAccess(scanId, token);
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const manifest = await getFullScanManifest(scanId);
    if (!manifest) return NextResponse.json({ error: "Scan not found" }, { status: 404 });
    return new NextResponse(JSON.stringify(manifest, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="scan-${scanId}-manifest.json"`,
        "Cache-Control": "no-store, private",
      },
    });
  } catch {
    return NextResponse.json({ error: "The scan service is temporarily unavailable" }, { status: 503 });
  }
}
