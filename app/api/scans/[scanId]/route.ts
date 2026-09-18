import { NextResponse } from "next/server";
import { assertScanAccess, getScanSnapshot, requestScanCancellation } from "@/lib/scans/db";
import { signedArtifactUrl } from "@/lib/scans/object-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function bearerToken(request: Request): string {
  const authorization = request.headers.get("authorization") || "";
  return authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
}

async function authorize(request: Request, scanId: string) {
  const token = bearerToken(request);
  if (!token) throw new Error("unauthorized");
  await assertScanAccess(scanId, token);
}

export async function GET(request: Request, { params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  try {
    await authorize(request, scanId);
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const snapshot = await getScanSnapshot(scanId);
    if (!snapshot) return NextResponse.json({ error: "Scan not found" }, { status: 404 });

    snapshot.screens = await Promise.all(
      snapshot.screens.map(async (screen) => {
        const screenshotKey = typeof screen.metadata.screenshotKey === "string" ? screen.metadata.screenshotKey : undefined;
        const fullPageKey = typeof screen.metadata.fullPageKey === "string" ? screen.metadata.fullPageKey : undefined;
        const metadata = { ...screen.metadata };
        delete metadata.screenshotKey;
        delete metadata.fullPageKey;
        return {
          ...screen,
          metadata,
          screenshotUrl: screenshotKey ? await signedArtifactUrl(screenshotKey) : undefined,
          fullPageScreenshotUrl: fullPageKey ? await signedArtifactUrl(fullPageKey) : undefined,
        };
      }),
    );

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
    await requestScanCancellation(scanId);
    return NextResponse.json({ status: "cancellation_requested" }, { status: 202 });
  } catch {
    return NextResponse.json({ error: "The scan service is temporarily unavailable" }, { status: 503 });
  }
}
