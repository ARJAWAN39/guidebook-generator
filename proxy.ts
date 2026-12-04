import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Keep proxy free of database imports; mirrors SESSION_COOKIE in lib/scans/session.ts.
const SESSION_COOKIE = "guidebook_session";

const PROTECTED_PREFIXES = [
  "/scan",
  "/scans",
  "/guidebooks",
  "/guidebook",
  "/screenshots",
  "/plan",
  "/understanding",
  "/safety-log",
  "/missing-figures",
  "/dashboard",
  "/team",
  "/activity",
  "/worker",
  "/account",
];

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Optimistic cookie-presence check before dynamic routes render.
 * Authoritative session validation and RBAC checks run in Server Components via lib/scans/dal.ts.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (!isProtectedPath(pathname)) {
    return NextResponse.next();
  }

  const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;
  if (!sessionToken) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|brand/|favicon\\.ico|icon\\.svg|apple-icon|opengraph-image|.*\\.(?:png|jpg|jpeg|svg|webp|ico|woff2?|css|js|map)$).*)",
  ],
};
