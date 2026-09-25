import { NextResponse } from "next/server";
import { assertScanAccess, getScanSnapshot, requestScanCancellation } from "@/lib/scans/db";
import { signedArtifactUrl } from "@/lib/scans/object-store";
import { extractScreenshotKey, refreshGuidebookImageUrls } from "@/lib/scans/guidebook-urls";
import { ownsScan } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function bearerToken(request: Request): string {
  const authorization = request.headers.get("authorization") || "";
  return authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
}

async function authorize(request: Request, scanId: string) {
  try {
    const token = bearerToken(request);
    if (!token) throw new Error("unauthorized");
    await assertScanAccess(scanId, token);
    return;
  } catch {
    // Fall through to session ownership below.
  }
  if (!(await ownsScan(request, scanId))) throw new Error("unauthorized");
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

    const keyToUrl = new Map<string, string>();
    snapshot.screens = await Promise.all(
      snapshot.screens.map(async (screen) => {
        const screenshotKey = typeof screen.metadata.screenshotKey === "string" ? screen.metadata.screenshotKey : undefined;
        const fullPageKey = typeof screen.metadata.fullPageKey === "string" ? screen.metadata.fullPageKey : undefined;
        const metadata = { ...screen.metadata };
        delete metadata.screenshotKey;
        delete metadata.fullPageKey;
        const screenshotUrl = screenshotKey ? await signedArtifactUrl(screenshotKey) : undefined;
        const fullPageScreenshotUrl = fullPageKey ? await signedArtifactUrl(fullPageKey) : undefined;
        if (screenshotKey && screenshotUrl) keyToUrl.set(screenshotKey, screenshotUrl);
        if (fullPageKey && fullPageScreenshotUrl) keyToUrl.set(fullPageKey, fullPageScreenshotUrl);
        return {
          ...screen,
          metadata,
          screenshotUrl,
          fullPageScreenshotUrl,
        };
      }),
    );

    // Stored guidebook markdown embeds signed URLs from scan time that expire
    // after 1h. Refresh any figure URLs pointing at this scan's screenshots so
    // figures keep rendering instead of degrading to text-only.
    if (snapshot.guidebook?.markdown) {
      const unknownKeys = new Set<string>();
      const imageUrlPattern = /\]\(https?:[^)\s]+\)/g;
      let m: RegExpExecArray | null;
      while ((m = imageUrlPattern.exec(snapshot.guidebook.markdown)) !== null) {
        const url = m[0].slice(2, -1);
        const key = extractScreenshotKey(url, scanId);
        if (key && !keyToUrl.has(key)) unknownKeys.add(key);
      }
      await Promise.all(
        [...unknownKeys].map(async (key) => {
          try {
            keyToUrl.set(key, await signedArtifactUrl(key));
          } catch {
            // Leave the original URL untouched if re-signing fails.
          }
        }),
      );
      snapshot.guidebook = {
        ...snapshot.guidebook,
        markdown: refreshGuidebookImageUrls(snapshot.guidebook.markdown, keyToUrl),
      };
    }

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
