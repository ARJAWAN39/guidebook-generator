import { NextResponse } from "next/server";
import { assertScanAccess, getScanSnapshot, requestScanCancellation } from "@/lib/scans/db";
import { refreshGuidebookImageUrls, screenshotApiUrl } from "@/lib/scans/guidebook-urls";
import { ownsScan } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function bearerToken(request: Request): string {
  const authorization = request.headers.get("authorization") || "";
  return authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
}

async function authorize(request: Request, scanId: string) {
  const token = bearerToken(request);
  if (token) {
    await assertScanAccess(scanId, token);
    return;
  }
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
    const snapshot = await getScanSnapshot(scanId);
    if (!snapshot) return NextResponse.json({ error: "Scan not found" }, { status: 404 });

    const keyToUrl = new Map<string, string>();
    // Relative same-origin figure URLs. Next behind the staging proxy sees an
    // internal localhost origin, so baking request.url into image links breaks
    // the browser; relative links always resolve against the public app.
    // `<img>` cannot send this request's bearer token, so carry it on the URL
    // for scans the viewer reaches by token rather than session ownership.
    const token = bearerToken(request);
    const apiUrl = (key: string): string => screenshotApiUrl(scanId, key, token || undefined);
    snapshot.screens = await Promise.all(
      snapshot.screens.map(async (screen) => {
        const screenshotKey = typeof screen.metadata.screenshotKey === "string" ? screen.metadata.screenshotKey : undefined;
        const fullPageKey = typeof screen.metadata.fullPageKey === "string" ? screen.metadata.fullPageKey : undefined;
        const metadata = { ...screen.metadata };
        delete metadata.screenshotKey;
        delete metadata.fullPageKey;
        const screenshotUrl = screenshotKey ? apiUrl(screenshotKey) : undefined;
        const fullPageScreenshotUrl = fullPageKey ? apiUrl(fullPageKey) : undefined;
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

    // Stored guidebook markdown may embed presigned URLs from scan time that
    // expire. Point every figure at the same-origin screens route instead so
    // figures keep rendering instead of degrading to text-only.
    if (snapshot.guidebook?.markdown) {
      const unknownKeys = new Set<string>();
      const imageUrlPattern = /\]\(https?:[^)\s]+\)/g;
      let m: RegExpExecArray | null;
      while ((m = imageUrlPattern.exec(snapshot.guidebook.markdown)) !== null) {
        const url = m[0].slice(2, -1);
        let key: string | undefined;
        try {
          const path = decodeURIComponent(new URL(url).pathname);
          key = path.match(/scans\/[^/]+\/screens\/[^?)\s]+/)?.[0].replace(/\/+$/, "");
        } catch {
          key = undefined;
        }
        if (key && !keyToUrl.has(key)) unknownKeys.add(key);
      }
      // Point every other figure at the same-origin screens route as
      // well: no expiry, and missing objects simply 404 instead of
      // showing a stale signed link.
      for (const key of unknownKeys) keyToUrl.set(key, apiUrl(key));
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
