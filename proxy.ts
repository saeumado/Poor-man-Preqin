import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import {
  getSafeRedirectPath,
  isPasscodeConfigured,
  SITE_AUTH_COOKIE,
  UNLOCK_PATH,
  verifyUnlockSession,
} from "@/lib/passcode-auth";

const PUBLIC_FILE_PATTERN = /\.[^/]+$/;

function isAllowedPath(pathname: string) {
  return (
    pathname === UNLOCK_PATH ||
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico" ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml" ||
    PUBLIC_FILE_PATTERN.test(pathname) ||
    pathname === "/api/unlock"
  );
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (isAllowedPath(pathname)) {
    return NextResponse.next();
  }

  if (!isPasscodeConfigured()) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "SITE_PASSCODE is not configured." },
        { status: 503 },
      );
    }

    const unlockUrl = request.nextUrl.clone();
    unlockUrl.pathname = UNLOCK_PATH;
    unlockUrl.search = "?error=config";
    return NextResponse.redirect(unlockUrl);
  }

  const sessionToken = request.cookies.get(SITE_AUTH_COOKIE)?.value;
  if (await verifyUnlockSession(sessionToken)) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Passcode required." }, { status: 401 });
  }

  const unlockUrl = request.nextUrl.clone();
  unlockUrl.pathname = UNLOCK_PATH;
  unlockUrl.searchParams.set(
    "next",
    getSafeRedirectPath(`${pathname}${search}`),
  );
  return NextResponse.redirect(unlockUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|.*\\..*).*)", "/api/:path*"],
};
