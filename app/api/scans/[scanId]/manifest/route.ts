import { NextResponse } from "next/server";
import { getFullScanManifest } from "@/lib/scans/db";
import { hasCapability } from "@/lib/scans/rbac";
import { getRequestUser, ownsScan } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  const actor = await getRequestUser(request);
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasCapability(actor, "scan.diagnostics.read")) {
    return NextResponse.json({ error: "Developer access required for raw scan manifests" }, { status: 403 });
  }
  if (!(await ownsScan(request, scanId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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
