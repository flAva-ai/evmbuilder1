import { NextRequest, NextResponse } from "next/server";
import { COOKIE_NAME, MAX_BODY_BYTES, accountsConfigured, accountsProblem } from "./config";
import { readSessionToken } from "./session";
import { HttpError } from "./flows-service";
import { getDb } from "./mongo-db";
import type { FlowDb } from "./flow-db";
import { SolanaRpcError } from "./helius";
import { allow } from "./rate-limit";
import { checkQuota, recordUsage } from "./usage-service";
import { isAdmin, type Feature } from "./plans";
import { loadSettings } from "./settings";

export function jsonError(e: unknown) {
  if (e instanceof SolanaRpcError) return NextResponse.json({ error: e.message }, { status: e.status });
  if (e instanceof RangeError) return NextResponse.json({ error: e.message }, { status: 400 });
  if (e instanceof HttpError) return NextResponse.json({ error: e.message, ...(e.code ? { code: e.code } : {}), ...e.extra }, { status: e.status });
  console.error(e);
  return NextResponse.json({ error: "Something went wrong on the server." }, { status: 500 });
}

/** Mutating requests must come from this site (the session cookie is also SameSite=Lax). */
export function assertSameOrigin(req: NextRequest) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) throw new HttpError(403, "Cross-site request blocked.");
}

export async function readJson(req: NextRequest): Promise<unknown> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY_BYTES) throw new HttpError(413, "That request is too large.");
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, "That request is too large.");
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "The request body isn't valid JSON.");
  }
}

export function requireConfigured() {
  if (!accountsConfigured()) throw new HttpError(503, `Accounts aren't set up on this server: ${accountsProblem()}. On Vercel, add the variables for the Production environment, then redeploy (changes only apply to new deployments).`);
}

export function currentUser(req: NextRequest): string | null {
  if (!accountsConfigured()) return null;
  return readSessionToken(req.cookies.get(COOKIE_NAME)?.value);
}

/**
 * Checks that apply to every signed-in request: a suspended account is refused, and while the site is in
 * maintenance mode everyone but admins gets a 503. Also loads the admin's settings (chain overrides) for this process.
 * Returns whether the account is an admin.
 */
export async function gate(db: FlowDb, owner: string): Promise<boolean> {
  const [settings, user] = await Promise.all([loadSettings(db), db.getUser(owner)]);
  const admin = isAdmin(owner) || (!!user?.admin && !user.suspended);
  if (user?.suspended && !isAdmin(owner)) throw new HttpError(403, "This account has been suspended.", "suspended");
  if (settings.site.maintenance && !admin) throw new HttpError(503, "Flava is down for maintenance. Please try again soon.", "maintenance");
  return admin;
}

/** Runs a handler for a signed-in user with the database connected. */
export async function withUser(req: NextRequest, fn: (db: FlowDb, owner: string) => Promise<NextResponse>) {
  try {
    assertSameOrigin(req);
    requireConfigured();
    const owner = currentUser(req);
    if (!owner) throw new HttpError(401, "Sign in to use saved flows in your account.", "signin_required");
    const db = await getDb();
    await gate(db, owner);
    return await fn(db, owner);
  } catch (e) {
    return jsonError(e);
  }
}

export function clientIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
}

/**
 * A server feature that costs something to run (compiling, AI, chain lookups). With accounts enabled the
 * caller must be signed in, must have allowance left this month, and every call is logged against them.
 * Without accounts configured (local development) it runs open and unlogged, as before.
 */
export type UsageMeta = Record<string, string | number>;

export async function withMetered(req: NextRequest, feature: Feature, fn: (u: { meta: UsageMeta }) => Promise<NextResponse>) {
  try {
    assertSameOrigin(req);
    if (!accountsConfigured()) return await fn({ meta: {} });
    const owner = currentUser(req);
    if (!owner) throw new HttpError(401, "Sign in with your wallet to use this.", "signin_required");
    const db = await getDb();
    await gate(db, owner);
    await checkQuota(db, owner, feature);
    const t0 = Date.now();
    const meta: UsageMeta = {};
    let res: NextResponse;
    try {
      res = await fn({ meta });
    } catch (e) {
      await recordUsage(db, owner, feature, e instanceof HttpError ? e.status : 500, Date.now() - t0, meta);
      throw e;
    }
    await recordUsage(db, owner, feature, res.status, Date.now() - t0, meta);
    return res;
  } catch (e) {
    return jsonError(e);
  }
}

/** Admin pages and APIs: a signed-in account listed in ADMIN_ACCOUNTS. */
export async function withAdmin(req: NextRequest, fn: (db: FlowDb, owner: string) => Promise<NextResponse>) {
  try {
    assertSameOrigin(req);
    requireConfigured();
    const owner = currentUser(req);
    if (!owner) throw new HttpError(401, "Sign in first.", "signin_required");
    const db = await getDb();
    if (!(await gate(db, owner))) throw new HttpError(403, "This account isn't an admin.");
    return await fn(db, owner);
  } catch (e) {
    return jsonError(e);
  }
}

export interface SolanaCtx {
  /** Signed-in account key ("sol:<pubkey>"), or null for an anonymous visitor. */
  owner: string | null;
  /** The signed-in Solana address, if any. */
  address: string | null;
  /** Logs an extra metered event for the signed-in account (no-op for anonymous callers). */
  log: (feature: Feature, status?: number) => Promise<void>;
}

/**
 * Solana endpoints. With accounts enabled the caller must be signed in with a Solana wallet (60 requests a
 * minute per account). Without accounts (nothing to sign in to), `anonymous: "allow"` endpoints serve
 * public chain data to anyone at 30 requests a minute per IP, and everything else answers 401.
 */
export async function withSolana(
  req: NextRequest,
  opts: { anonymous: "allow" | "deny"; /** Counted against the monthly plan limit and logged when the caller is signed in. */ feature?: Feature; /** Requests per minute: per signed-in account, and per IP without accounts. Defaults 60 / 30. */ limits?: { account: number; ip: number } },
  fn: (ctx: SolanaCtx) => Promise<NextResponse>,
) {
  try {
    assertSameOrigin(req);
    if (accountsConfigured()) {
      const owner = currentUser(req);
      if (!owner) throw new HttpError(401, "Sign in with a Solana wallet to use this.", "signin_required");
      // Wallet and email accounts can use the Solana tools; an EVM wallet account can't.
      if (!owner.startsWith("sol:") && !owner.startsWith("mail:")) throw new HttpError(403, "These tools are for Solana accounts.");
      if (!allow(`sol:${owner}${opts.limits ? ":bulk" : ""}`, opts.limits?.account ?? 60, 60_000)) throw new HttpError(429, "Too many requests. Wait a minute and try again.");
      const db = await getDb();
      await gate(db, owner);
      if (opts.feature) await checkQuota(db, owner, opts.feature);
      const t0 = Date.now();
      const log = async (feature: Feature, status = 200) => recordUsage(db, owner, feature, status, 0);
      let res: NextResponse;
      try {
        res = await fn({ owner, address: owner.startsWith("sol:") ? owner.slice(4) : null, log });
      } catch (e) {
        if (opts.feature) await recordUsage(db, owner, opts.feature, e instanceof HttpError ? e.status : e instanceof SolanaRpcError ? e.status : 500, Date.now() - t0);
        throw e;
      }
      if (opts.feature) await recordUsage(db, owner, opts.feature, res.status, Date.now() - t0);
      return res;
    }
    if (opts.anonymous !== "allow") throw new HttpError(401, "Sign in with a Solana wallet to use this.");
    if (!allow(`ip:${clientIp(req)}${opts.limits ? ":bulk" : ""}`, opts.limits?.ip ?? 30, 60_000)) throw new HttpError(429, "Too many requests. Wait a minute and try again.");
    return await fn({ owner: null, address: null, log: async () => {} });
  } catch (e) {
    return jsonError(e);
  }
}
