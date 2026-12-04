import { NextResponse } from "next/server";
import { getScanSnapshot, recordAuditEvent, requestScanCancellation } from "@/lib/scans/db";
import { removeQueuedScanJob } from "@/lib/scans/queue";
import { getHydratedScanSnapshot } from "@/lib/scans/snapshot";
import { getRequestUser, ownsScan } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function authorize(request: Request, scanId: string) {
  const isOwner = await ownsScan(request, scanId);
  if (isOwner) return;
  throw new Error("unauthorized");
}

export async function GET(request: Request, { params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  try {
    await authorize(request, scanId);
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const snapshot = await getHydratedScanSnapshot(scanId);
    if (!snapshot) return NextResponse.json({ error: "Scan not found" }, { status: 404 });

    return NextResponse.json(snapshot, { headers: { "Cache-Control": "no-store, private" } });
  } catch {
    return NextResponse.json({ error: "The scan service is temporarily unavailable" }, { status: 503 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  try {
    await authorize(request, scanId);
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const snapshot = await getScanSnapshot(scanId);
    if (!snapshot) return NextResponse.json({ error: "Scan not found" }, { status: 404 });
    if (["completed", "partial", "blocked", "failed", "cancelled"].includes(snapshot.status)) {
      return NextResponse.json({ status: snapshot.status });
    }
    const outcome = await requestScanCancellation(scanId);
    await removeQueuedScanJob(scanId).catch(() => undefined);
    const actor = await getRequestUser(request);
    if (actor) await recordAuditEvent({ actor, action: "scan.cancellation_requested", targetType: "scan", targetId: scanId, metadata: { siteUrl: snapshot.siteUrl, outcome } });
    return NextResponse.json({ status: outcome }, { status: outcome === "cancelled" ? 200 : 202 });
  } catch {
    return NextResponse.json({ error: "The scan service is temporarily unavailable" }, { status: 503 });
  }
}
