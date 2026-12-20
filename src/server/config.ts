/** Server-side settings for accounts and cloud flows. Nothing here is sent to the browser. */
/** Local development only: keep flows in server memory instead of MongoDB. Never honoured in production. */
export function memoryDbEnabled(): boolean {
  return process.env.AFB_DEV_MEMORY_DB === "1" && process.env.NODE_ENV !== "production";
}

export function accountsConfigured(): boolean {
  const secretOk = !!process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 32;
  return secretOk && (!!process.env.MONGODB_URI || memoryDbEnabled());
}

export function authSecret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET must be set to a random string of at least 32 characters.");
  return s;
}

export const MAX_FLOWS_PER_USER = 200;
export const MAX_BODY_BYTES = 5 * 1024 * 1024;
export const SESSION_DAYS = 30;
export const NONCE_TTL_SECONDS = 300;
export const COOKIE_NAME = "afb_session";
