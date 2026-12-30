import { createHmac, timingSafeEqual } from "node:crypto";
import { authSecret, COOKIE_NAME, SESSION_DAYS } from "./config";

/**
 * Stateless signed session: `base64url(payload).base64url(hmac)`. The payload is only an address and an
 * expiry, so there's nothing secret in it, but it can't be forged or altered without AUTH_SECRET.
 */
interface Payload {
  sub: string; // owner key: lowercase 0x address (EVM) or "sol:<base58 public key>" (Solana)
  exp: number; // unix seconds
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");

function sign(data: string) {
  return createHmac("sha256", authSecret()).update(data).digest();
}

export const isOwnerKey = (s: string) => /^0x[0-9a-f]{40}$/.test(s) || /^sol:[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s) || /^mail:[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(s);

export function createSessionToken(ownerKey: string, now = Date.now()): string {
  const payload: Payload = { sub: ownerKey, exp: Math.floor(now / 1000) + SESSION_DAYS * 86400 };
  const body = b64(JSON.stringify(payload));
  return `${body}.${b64(sign(body))}`;
}

export function readSessionToken(token: string | undefined | null, now = Date.now()): string | null {
  if (!token) return null;
  const [body, mac, extra] = token.split(".");
  if (!body || !mac || extra !== undefined) return null;
  const expected = sign(body);
  let given: Buffer;
  try {
    given = Buffer.from(mac, "base64url");
  } catch {
    return null;
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Payload;
    if (typeof p.sub !== "string" || !isOwnerKey(p.sub)) return null;
    if (typeof p.exp !== "number" || p.exp * 1000 < now) return null;
    return p.sub;
  } catch {
    return null;
  }
}

export function sessionCookie(token: string, secure: boolean) {
  return {
    name: COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  };
}
