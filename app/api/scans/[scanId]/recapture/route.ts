import { NextResponse } from "next/server";
import { getScanSnapshot, recordAuditEvent } from "@/lib/scans/db";
import { enqueueRecapture } from "@/lib/scans/queue";
import { getRequestUser, ownsScan } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Queue a single-step recapture ("Re-generate this figure"). Validates the
 * step exists in the scan plan, then hands a recapture job to the worker.
 * The UI polls the snapshot until the fresh screenshot lands, then calls
 * resynthesize to rebuild the guide.
 */
export async function POST(request: Request, { params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  try {
    if (!(await ownsScan(request, scanId))) throw new Error("unauthorized");
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let stepId = "";
  try {
    const body = (await request.json()) as { stepId?: unknown };
    if (typeof body.stepId === "string") stepId = body.stepId.trim();
  } catch {
    // fall through to validation error
  }
  if (!stepId) {
    return NextResponse.json({ error: "stepId is required" }, { status: 400 });
  }

  try {
    const snapshot = await getScanSnapshot(scanId);
    if (!snapshot) {
      return NextResponse.json({ error: "Scan not found" }, { status: 404 });
    }
    const planSteps = snapshot.plan?.sections.flatMap((section) => section.steps) || [];
    const matched =
      planSteps.find((s) => s.id === stepId) ||
      planSteps.find((s) => s.title.toLowerCase() === stepId.toLowerCase());
    if (!matched) {
      return NextResponse.json({ error: "stepId not found in scan plan" }, { status: 404 });
    }
    const jobId = await enqueueRecapture(scanId, matched.id);
    const actor = await getRequestUser(request);
    if (actor) await recordAuditEvent({ actor, action: "scan.recapture_queued", targetType: "scan", targetId: scanId, metadata: { stepId: matched.id, title: matched.title } });
    return NextResponse.json({ success: true, jobId, stepId: matched.id, title: matched.title });
  } catch (error) {
    console.error("Recapture enqueue failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to queue recapture" },
      { status: 500 },
    );
  }
}
