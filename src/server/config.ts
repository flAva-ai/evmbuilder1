/** Server-side settings for accounts and cloud flows. Nothing here is sent to the browser. */
/** Local development only: keep flows in server memory instead of MongoDB. Never honoured in production. */
export function memoryDbEnabled(): boolean {
  return process.env.AFB_DEV_MEMORY_DB === "1" && process.env.NODE_ENV !== "production";
}

export function accountsConfigured(): boolean {
  const secretOk = !!process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 32;
  return secretOk && (!!process.env.MONGODB_URI || memoryDbEnabled());
}

/** Says exactly what is wrong with the account settings (never the values), or null when they are fine. */
export function accountsProblem(): string | null {
  const problems: string[] = [];
  const secret = process.env.AUTH_SECRET;
  if (!secret) problems.push("AUTH_SECRET is not set");
  else if (secret.length < 32) problems.push(`AUTH_SECRET is only ${secret.length} characters (it needs at least 32; make one with: openssl rand -base64 48)`);
  if (!process.env.MONGODB_URI && !memoryDbEnabled()) problems.push("MONGODB_URI is not set");
  return problems.length ? problems.join("; ") : null;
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
