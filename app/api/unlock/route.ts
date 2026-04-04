import { NextResponse } from "next/server";

import {
  createUnlockSession,
  getSafeRedirectPath,
  isPasscodeConfigured,
  isValidPasscode,
  SESSION_TTL_SECONDS,
  SITE_AUTH_COOKIE,
  UNLOCK_PATH,
} from "@/lib/passcode-auth";

export async function POST(request: Request) {
  const formData = await request.formData();
  const passcode = String(formData.get("passcode") ?? "");
  const nextPath = getSafeRedirectPath(String(formData.get("next") ?? "/"));
  const requestUrl = new URL(request.url);

  if (!isPasscodeConfigured()) {
    return NextResponse.redirect(
      new URL(`${UNLOCK_PATH}?error=config`, requestUrl),
      { status: 303 },
    );
  }

  if (!isValidPasscode(passcode)) {
    const invalidUrl = new URL(UNLOCK_PATH, requestUrl);
    invalidUrl.searchParams.set("error", "invalid");
    if (nextPath !== "/") {
      invalidUrl.searchParams.set("next", nextPath);
    }

    return NextResponse.redirect(invalidUrl, { status: 303 });
  }

  const sessionToken = await createUnlockSession();
  const response = NextResponse.redirect(new URL(nextPath, requestUrl), {
    status: 303,
  });

  response.cookies.set({
    name: SITE_AUTH_COOKIE,
    value: sessionToken,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });

  return response;
}
