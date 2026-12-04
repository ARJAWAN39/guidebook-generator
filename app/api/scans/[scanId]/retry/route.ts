import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAccessToken, hashAccessToken } from "@/lib/scans/crypto";
import {
  cloneScanScreens,
  createScanRecord,
  getScanSnapshot,
  recordAuditEvent,
} from "@/lib/scans/db";
import { deleteArtifact, putCredentials } from "@/lib/scans/object-store";
import { enqueueScan } from "@/lib/scans/queue";
import { getRequestUser, ownsScan } from "@/lib/scans/session";
import { DEFAULT_SCAN_LIMITS } from "@/lib/scans/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const retrySchema = z.object({
  username: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(1_024),
});

/**
 * Section retry: clones the failed scan's captured screens into a fresh scan
 * and re-runs only the steps with missing evidence. The worker skips any plan
 * step whose title already has a screenshot, resuming from the exact failed
 * section instead of re-running the whole scan.
 */
export async function POST(request: Request, { params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  const actor = await getRequestUser(request);
  try {
    if (!actor || !(await ownsScan(request, scanId))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON with username and password" }, { status: 400 });
  }
  const parsed = retrySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid retry request: WordPress username and password are required" }, { status: 400 });
  }

  try {
    const snapshot = await getScanSnapshot(scanId);
    if (!snapshot) return NextResponse.json({ error: "Scan not found" }, { status: 404 });
    if (!snapshot.plan) return NextResponse.json({ error: "Original scan has no plan to resume from" }, { status: 409 });
    if (snapshot.screens.length === 0) {
      return NextResponse.json({ error: "Original scan captured no screens; start a fresh scan instead" }, { status: 409 });
    }

    const newScanId = randomUUID();
    const accessToken = createAccessToken();
    const secretRef = await putCredentials(newScanId, {
      username: parsed.data.username,
      password: parsed.data.password,
    });
    try {
      await createScanRecord({
        id: newScanId,
        accessTokenHash: hashAccessToken(accessToken),
        siteUrl: snapshot.siteUrl,
        siteOrigin: new URL(snapshot.siteUrl).origin,
        prompt: snapshot.prompt || "",
        limits: {
          ...DEFAULT_SCAN_LIMITS,
          ...(snapshot.limits?.guideProfile ? { guideProfile: snapshot.limits.guideProfile } : {}),
          ...(snapshot.limits?.guideAddons ? { guideAddons: snapshot.limits.guideAddons } : {}),
        },
        secretRef,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000),
        userId: actor.id,
      });
      const reused = await cloneScanScreens(scanId, newScanId);
      await enqueueScan(newScanId);
      await recordAuditEvent({ actor, action: "scan.retried", targetType: "scan", targetId: newScanId, metadata: { resumedFrom: scanId, reusedScreens: reused } });
      return NextResponse.json(
        {
          scanId: newScanId,
          statusUrl: `/api/scans/${newScanId}`,
          resumedFrom: scanId,
          reusedScreens: reused,
          failedSection: snapshot.progress.failedSection || null,
        },
        { status: 202, headers: { "Cache-Control": "no-store" } },
      );
    } catch (error) {
      await deleteArtifact(secretRef).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to start section retry";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
