import { createHash, randomBytes } from "node:crypto";
import type { FlowDb } from "./flow-db";
import { HttpError } from "./flows-service";
import { assertPublicHttps } from "./explorer-verify";
import { allow } from "./rate-limit";
import { memoryDbEnabled } from "./config";
import { isAdmin } from "./plans";
import { loadSettings } from "./settings";

/** A sign-in link works once and for this long. (The database also deletes old tokens after ten minutes.) */
export const EMAIL_LINK_MINUTES = 10;
const MARKER = "email-login";

/** Lowercase, trimmed and checked for a plausible shape. Returns null when it isn't an email address. */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const e = raw.trim().toLowerCase();
  if (e.length > 254 || /[\s,;:<>()"\\]/.test(e)) return null;
  const m = /^([^@]{1,64})@([^@]{1,190})$/.exec(e);
  if (!m || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(m[1]) || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(m[2]) || m[2].split(".").some((p) => !p || p.startsWith("-") || p.endsWith("-"))) return null;
  return e;
}
export const emailOwnerKey = (email: string) => `mail:${email}`;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** True when this server can send sign-in emails (or is a local dev server that shows the link instead). */
export function emailSignInAvailable(): boolean {
  return !!process.env.RESEND_API_KEY || devLinks();
}
function devLinks(): boolean {
  return memoryDbEnabled() && process.env.NODE_ENV !== "production";
}

function appBase(origin: string): string {
  const fixed = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (fixed) {
    if (!/^https?:\/\//.test(fixed)) throw new HttpError(503, "APP_URL must start with https://, for example https://flavatech.net.");
    return fixed;
  }
  // Never build the link from the request's own Host header in production: a forged header would aim the link at someone else's site.
  if (process.env.NODE_ENV === "production") throw new HttpError(503, "Email sign-in needs APP_URL set on the server (for example https://flavatech.net).");
  return origin;
}

async function sendMail(to: string, link: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new HttpError(503, "Email sign-in isn't set up on this server (RESEND_API_KEY is missing).");
  const from = process.env.EMAIL_FROM?.trim();
  if (!from) throw new HttpError(503, "Email sign-in needs EMAIL_FROM set on the server (for example Flava <login@flavatech.net>).");
  const url = process.env.RESEND_API_URL?.trim() || "https://api.resend.com/emails";
  await assertPublicHttps(url, "email service address");
  const text = `Sign in to Flava\n\nOpen this link to sign in. It works once and expires in ${EMAIL_LINK_MINUTES} minutes:\n\n${link}\n\nIf you didn't ask for this, ignore this email. Nobody can sign in without the link.`;
  const html = `<p>Sign in to Flava</p><p><a href="${link}">Open Flava and sign in</a></p><p>The link works once and expires in ${EMAIL_LINK_MINUTES} minutes. If you didn't ask for this, ignore this email.</p>`;
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: [to], subject: "Your Flava sign-in link", text, html }), signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new HttpError(502, "Couldn't reach the email service. Try again in a minute.");
  }
  if (!res.ok) {
    console.error("email send failed", res.status); // never log the key or the address
    throw new HttpError(502, "The email service refused the message. Check RESEND_API_KEY and that EMAIL_FROM is a verified sender.");
  }
}

/**
 * Starts an email sign-in. Always answers the same way for any address (so it can't be used to find out who has an
 * account). On a local dev server without an email service, the link is returned instead of sent.
 */
export async function startEmailSignIn(db: FlowDb, rawEmail: unknown, origin: string, ip: string, now = Date.now()): Promise<{ devLink?: string }> {
  const email = normalizeEmail(rawEmail);
  if (!email) throw new HttpError(400, "That doesn't look like an email address.");
  if (!emailSignInAvailable()) throw new HttpError(503, "Email sign-in isn't set up on this server.");
  if (!allow(`email-ip:${ip}`, 10, 3_600_000, now) || !allow(`email-to:${email}`, 3, 600_000, now)) throw new HttpError(429, "Too many sign-in emails. Wait a few minutes and try again.");
  const base = appBase(origin);
  const token = randomBytes(32).toString("base64url");
  await db.insertNonce({ _id: hash(token), address: emailOwnerKey(email), message: MARKER, createdAt: now });
  const link = `${base}/?signin=${token}`;
  if (!process.env.RESEND_API_KEY && devLinks()) return { devLink: link };
  await sendMail(email, link);
  return {};
}

/** Spends a sign-in token and returns the account key it was issued for. */
export async function verifyEmailToken(db: FlowDb, token: unknown, now = Date.now()): Promise<string> {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new HttpError(400, "That sign-in link isn't valid.");
  const stored = await db.takeNonce(hash(token));
  if (!stored || stored.message !== MARKER || now - stored.createdAt > EMAIL_LINK_MINUTES * 60_000) throw new HttpError(401, "That sign-in link has expired or was already used. Ask for a new one.");
  return stored.address;
}

/** Rules every sign-in (wallet or email) must pass before a session is issued. */
export async function assertMaySignIn(db: FlowDb, owner: string): Promise<void> {
  const [settings, user] = await Promise.all([loadSettings(db), db.getUser(owner)]);
  if (user?.suspended && !isAdmin(owner)) throw new HttpError(403, "This account has been suspended.", "suspended");
  const admin = isAdmin(owner) || !!user?.admin;
  if (settings.site.maintenance && !admin) throw new HttpError(503, "Flava is down for maintenance. Please try again soon.", "maintenance");
  if (!user && !admin && !settings.site.signupsOpen) throw new HttpError(403, "New sign-ups are paused right now. If you already have an account, sign in the way you did before.", "signups_closed");
}
