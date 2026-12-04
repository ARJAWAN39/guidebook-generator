import { NextResponse } from "next/server";
import { z } from "zod";
import { parseGuidebookChapters } from "@/lib/scans/chapter-visibility";
import { getScanSnapshot, updateScan } from "@/lib/scans/db";
import { ownsScan } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchChaptersSchema = z.object({
  hiddenChapters: z.array(z.string().trim().min(1).max(120)).max(50),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  if (!(await ownsScan(request, scanId))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = patchChaptersSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid chapter selection" }, { status: 400 });
  }

  const snapshot = await getScanSnapshot(scanId);
  if (!snapshot) {
    return NextResponse.json({ error: "Scan not found" }, { status: 404 });
  }
  if (!snapshot.guidebook?.markdown) {
    return NextResponse.json({ error: "Guidebook is not ready" }, { status: 409 });
  }

  const chapters = parseGuidebookChapters(snapshot.guidebook.markdown);
  const validKeys = new Set(chapters.map((c) => c.key));
  const hiddenChapters = Array.from(new Set(parsed.data.hiddenChapters.filter((key) => validKeys.has(key))));

  if (chapters.length > 0 && hiddenChapters.length >= chapters.length) {
    return NextResponse.json({ error: "At least one chapter must stay visible." }, { status: 400 });
  }

  await updateScan(scanId, {
    limits: {
      ...snapshot.limits,
      hiddenChapters,
    },
  });

  return NextResponse.json({
    hiddenChapters,
    visibleCount: Math.max(0, chapters.length - hiddenChapters.length),
    totalCount: chapters.length,
  });
}
