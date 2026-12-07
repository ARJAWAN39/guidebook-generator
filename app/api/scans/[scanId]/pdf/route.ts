import { NextResponse } from "next/server";
import { getScanSnapshot } from "@/lib/scans/db";
import { checkRateLimit } from "@/lib/scans/rate-limit";
import { ownsScan } from "@/lib/scans/session";
import { generateGuidebookPdf, GUIDEBOOK_PDF_TEMPLATE_VERSION } from "@/lib/pdf/guidebook-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_CONCURRENT_PDFS = 2;
let activePdfRenders = 0;

async function authorize(request: Request, scanId: string): Promise<void> {
  if (await ownsScan(request, scanId)) return;
  throw new Error("unauthorized");
}

export async function POST(request: Request, { params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  try {
    await authorize(request, scanId);
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rateLimit = checkRateLimit(request, "scan-pdf", 10, 5 * 60 * 1000);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many PDF export requests. Please wait a moment and try again." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }
  if (activePdfRenders >= MAX_CONCURRENT_PDFS) {
    return NextResponse.json(
      { error: "PDF renderer is busy. Please retry in a few seconds." },
      { status: 429, headers: { "Retry-After": "5" } },
    );
  }

  activePdfRenders += 1;
  try {
    const snapshot = await getScanSnapshot(scanId);
    if (!snapshot) return NextResponse.json({ error: "Scan not found" }, { status: 404 });
    if (!snapshot.guidebook?.markdown) return NextResponse.json({ error: "Guidebook is not ready" }, { status: 409 });
    const pdf = await generateGuidebookPdf(snapshot);
    return new NextResponse(new Uint8Array(pdf.bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${pdf.fileName}"`,
        "Content-Length": String(pdf.bytes.byteLength),
        "X-Guidebook-Pages": String(pdf.pages),
        "X-Guidebook-Template": GUIDEBOOK_PDF_TEMPLATE_VERSION,
        "Cache-Control": "no-store, private",
      },
    });
  } catch (error) {
    console.error("[guidebook-pdf] generation failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "PDF generation failed. Please try again." }, { status: 500 });
  } finally {
    activePdfRenders = Math.max(0, activePdfRenders - 1);
  }
}
