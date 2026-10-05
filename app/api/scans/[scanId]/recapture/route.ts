import { NextResponse } from "next/server";
import { assertScanAccess, getScanSnapshot } from "@/lib/scans/db";
import { enqueueRecapture } from "@/lib/scans/queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function bearerToken(request: Request): string {
  const authorization = request.headers.get("authorization") || "";
  return authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
}

/**
 * Queue a single-step recapture ("Re-generate this figure"). Validates the
 * step exists in the scan plan, then hands a recapture job to the worker.
 * The UI polls the snapshot until the fresh screenshot lands, then calls
 * resynthesize to rebuild the guide.
 */
export async function POST(request: Request, { params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  try {
    const token = bearerToken(request);
    if (!token) throw new Error("unauthorized");
    await assertScanAccess(scanId, token);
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
    return NextResponse.json({ success: true, jobId, stepId: matched.id, title: matched.title });
  } catch (error) {
    console.error("Recapture enqueue failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to queue recapture" },
      { status: 500 },
    );
  }
}
