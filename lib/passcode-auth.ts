const encoder = new TextEncoder();

export const SITE_AUTH_COOKIE = "site_unlock";
export const UNLOCK_PATH = "/unlock";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

function getPasscodeValue() {
  return process.env.SITE_PASSCODE ?? "";
}

export function isPasscodeConfigured() {
  return getPasscodeValue().length > 0;
}

async function importSigningKey() {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(`preqin-site-auth:${getPasscodeValue()}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

function toHex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function signExpiry(expiresAt: number) {
  const key = await importSigningKey();
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(String(expiresAt)),
  );

  return toHex(signature);
}

function timingSafeEqual(left: string, right: string) {
  if (left.length !== right.length) {
    return false;
  }

  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }

  return mismatch === 0;
}

export async function createUnlockSession() {
  const expiresAt = Date.now() + SESSION_TTL_SECONDS * 1000;
  const signature = await signExpiry(expiresAt);

  return `${expiresAt}.${signature}`;
}

export async function verifyUnlockSession(sessionToken?: string | null) {
  if (!isPasscodeConfigured() || !sessionToken) {
    return false;
  }

  const [expiresAtRaw, providedSignature] = sessionToken.split(".");
  if (!expiresAtRaw || !providedSignature) {
    return false;
  }

  const expiresAt = Number(expiresAtRaw);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    return false;
  }

  const expectedSignature = await signExpiry(expiresAt);
  return timingSafeEqual(providedSignature, expectedSignature);
}

export function isValidPasscode(candidate: string) {
  const passcode = getPasscodeValue();
  return passcode.length > 0 && candidate === passcode;
}

export function getSafeRedirectPath(nextPath?: string | null) {
  if (!nextPath || !nextPath.startsWith("/") || nextPath.startsWith("//")) {
    return "/";
  }

  if (nextPath === UNLOCK_PATH || nextPath.startsWith(`${UNLOCK_PATH}?`)) {
    return "/";
  }

  return nextPath;
}
