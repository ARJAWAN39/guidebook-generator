import { NextResponse } from "next/server";
import { assertScanAccess, getScanSnapshot, scanOwnsScreenKey } from "@/lib/scans/db";
import { getArtifactBytes } from "@/lib/scans/object-store";
import { isServeableScreenKey } from "@/lib/scans/guidebook-urls";
import { ownsScan } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function bearerToken(request: Request): string {
  const authorization = request.headers.get("authorization") || "";
  return authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
}

async function authorize(request: Request, scanId: string) {
  // Figures are loaded by `<img>`, which cannot send a bearer header, so the
  // access token may arrive as `?token=` on the URL built by screenshotApiUrl.
  const token = bearerToken(request) || new URL(request.url).searchParams.get("token") || "";
  if (token) {
    await assertScanAccess(scanId, token);
    return;
  }
  const isOwner = await ownsScan(request, scanId);
  if (isOwner) return;
  throw new Error("unauthorized");
}

function contentTypeFor(key: string, stored?: string): string {
  if (stored) return stored;
  if (/\.jpe?g$/i.test(key)) return "image/jpeg";
  if (/\.webp$/i.test(key)) return "image/webp";
  return "image/png";
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ scanId: string; key: string[] }> },
) {
  const { scanId, key: keyParts } = await params;
  try {
    await authorize(request, scanId);
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const key = (keyParts || []).join("/");
  if (!isServeableScreenKey(key)) {
    return NextResponse.json({ error: "Invalid screenshot key" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  try {
    const snapshot = await getScanSnapshot(scanId);
    if (!snapshot) return NextResponse.json({ error: "Scan not found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
    if (!(await scanOwnsScreenKey(scanId, key))) {
      return NextResponse.json({ error: "Screenshot not found for this scan" }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    const { bytes, contentType } = await getArtifactBytes(key);
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type": contentTypeFor(key, contentType),
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, max-age=300, must-revalidate",
      },
    });
  } catch {
    return NextResponse.json({ error: "The scan service is temporarily unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
