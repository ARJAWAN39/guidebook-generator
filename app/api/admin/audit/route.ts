import { NextResponse } from "next/server";
import { listAuditEvents } from "@/lib/scans/db";
import { hasCapability } from "@/lib/scans/rbac";
import { getRequestUser } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const actor = await getRequestUser(request);
  if (!hasCapability(actor, "audit.read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const url = new URL(request.url);
  const requestedLimit = Number(url.searchParams.get("limit") || 100);
  const limit = Number.isFinite(requestedLimit) ? requestedLimit : 100;
  return NextResponse.json(
    { events: await listAuditEvents(limit) },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}
