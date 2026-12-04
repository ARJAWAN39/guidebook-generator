import { NextResponse } from "next/server";
import { getScanSnapshot } from "@/lib/scans/db";
import { ownsScan } from "@/lib/scans/session";
import { buildGuidebookHtml, GUIDEBOOK_PDF_TEMPLATE_VERSION } from "@/lib/pdf/guidebook-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  if (!(await ownsScan(request, scanId))) {
    return new NextResponse("Unauthorized", {
      status: 401,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  try {
    const snapshot = await getScanSnapshot(scanId);
    if (!snapshot) {
      return new NextResponse("Scan not found", {
        status: 404,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    if (!snapshot.guidebook?.markdown) {
      return new NextResponse("Guidebook is not ready", {
        status: 409,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }

    const html = await buildGuidebookHtml(snapshot, { mode: "preview" });
    return new NextResponse(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store, private",
        "X-Frame-Options": "SAMEORIGIN",
        "X-Guidebook-Template": GUIDEBOOK_PDF_TEMPLATE_VERSION,
      },
    });
  } catch (error) {
    console.error("[guidebook-preview] render failed", error instanceof Error ? error.message : error);
    return new NextResponse("Preview failed to render.", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
}
