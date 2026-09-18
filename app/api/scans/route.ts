import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createAccessToken, hashAccessToken } from "@/lib/scans/crypto";
import { createScanRecord, deleteScanRecord } from "@/lib/scans/db";
import { deleteArtifact, putCredentials } from "@/lib/scans/object-store";
import { enqueueScan } from "@/lib/scans/queue";
import { assertPublicHttpUrl, normalizeSiteUrl } from "@/lib/scans/security";
import { createScanSchema, DEFAULT_SCAN_LIMITS } from "@/lib/scans/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > 16_384) {
    return NextResponse.json({ error: "Request body is too large" }, { status: 413 });
  }

  try {
    const parsed = createScanSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid scan request", issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })) },
        { status: 400 },
      );
    }

    const target = await assertPublicHttpUrl(normalizeSiteUrl(parsed.data.siteUrl));
    const scanId = randomUUID();
    const accessToken = createAccessToken();
    const limits = { ...DEFAULT_SCAN_LIMITS, ...parsed.data.limits };
    let secretRef: string | undefined;

    try {
      secretRef = await putCredentials(scanId, { username: parsed.data.username, password: parsed.data.password });
      await createScanRecord({
        id: scanId,
        accessTokenHash: hashAccessToken(accessToken),
        siteUrl: target.toString(),
        siteOrigin: target.origin,
        prompt: parsed.data.prompt,
        limits,
        secretRef,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000),
      });
      await enqueueScan(scanId);
    } catch (error) {
      if (secretRef) await deleteArtifact(secretRef).catch(() => undefined);
      await deleteScanRecord(scanId).catch(() => undefined);
      throw error;
    }

    return NextResponse.json(
      {
        scanId,
        accessToken,
        statusUrl: `/api/scans/${scanId}`,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000).toISOString(),
      },
      { status: 202, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create scan";
    const isInputError = /HTTPS|private|reserved|routable|destination|URL/i.test(message);
    return NextResponse.json(
      { error: isInputError ? message : "The scan service is not configured or temporarily unavailable" },
      { status: isInputError ? 400 : 503 },
    );
  }
}
