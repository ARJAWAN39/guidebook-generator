import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

let cachedScript: Promise<string> | undefined;

function loadPagedJs(): Promise<string> {
  if (!cachedScript) {
    cachedScript = readFile(
      path.join(process.cwd(), "node_modules", "pagedjs", "dist", "paged.polyfill.min.js"),
      "utf8",
    );
  }
  return cachedScript;
}

export async function GET() {
  try {
    const script = await loadPagedJs();
    return new NextResponse(script, {
      headers: {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "public, max-age=86400, immutable",
      },
    });
  } catch {
    return new NextResponse("// Paged.js unavailable", {
      status: 503,
      headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
}
