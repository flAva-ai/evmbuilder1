import { randomUUID } from "node:crypto";
import type { EventDoc } from "./flow-db";

/* Page-view and deployment analytics. Privacy by design: no IP, user agent or cookie is stored; a visitor is a random id the browser made. */

const BOT = /bot|crawl|spider|slurp|facebookexternalhit|preview|monitor|uptime|lighthouse/i;

const clean = (v: unknown, re: RegExp, max: number): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s && s.length <= max && re.test(s) ? s : null; // too long means reject, never silently cut
};

/**
 * Turns what the browser sent into a stored event, or null when it should be ignored (a bot, or nonsense).
 * Every field is checked against a strict pattern and length: this endpoint is public, so it must not be a way to fill the database with junk.
 * `owner` comes from the signed session on the server, never from the request body.
 */
export function parseEvent(body: unknown, ctx: { owner: string | null; userAgent: string | null; siteHost: string | null; now?: number }): EventDoc | null {
  if (!body || typeof body !== "object") return null;
  if (ctx.userAgent && BOT.test(ctx.userAgent)) return null;
  const b = body as Record<string, unknown>;
  const kind = b.kind === "pageview" || b.kind === "deploy" ? b.kind : null;
  const visitor = clean(b.visitor, /^[A-Za-z0-9-]{8,64}$/, 64);
  if (!kind || !visitor) return null;
  // A signed-in account already says which chain family it is; otherwise trust what the browser says.
  const family = ctx.owner ? (ctx.owner.startsWith("sol:") ? "solana" : "evm") : b.family === "evm" || b.family === "solana" ? b.family : null;
  const at = ctx.now ?? Date.now();

  if (kind === "pageview") {
    const rawPath = typeof b.path === "string" ? b.path.split(/[?#]/)[0] : "";
    const path = clean(rawPath, /^\/[A-Za-z0-9/_\-.]*$/, 120);
    if (!path) return null;
    let referrer: string | null = null;
    if (typeof b.referrer === "string" && b.referrer) {
      try {
        const host = new URL(b.referrer).host.toLowerCase().slice(0, 100);
        if (host && host !== ctx.siteHost?.toLowerCase()) referrer = host;
      } catch {
        /* not a URL */
      }
    }
    return { _id: randomUUID(), kind, at, visitor, path, referrer, family, owner: ctx.owner, network: null, ok: null, ref: null, label: null };
  }

  const network = clean(b.network, /^[A-Za-z0-9_. -]{1,40}$/, 40);
  if (!network || typeof b.ok !== "boolean" || !family) return null;
  return {
    _id: randomUUID(), kind, at, visitor, path: null, referrer: null, family, owner: ctx.owner,
    network: network.toLowerCase(), ok: b.ok,
    ref: clean(b.ref, /^[A-Za-z0-9:._-]{1,100}$/, 100),
    label: clean(b.label, /^[A-Za-z0-9_. -]{1,60}$/, 60),
  };
}

export interface DayRow {
  day: string;
  views: number;
  visitors: number;
  deploys: number;
  deployFailed: number;
}

export interface AnalyticsReport {
  days: number;
  since: number;
  /** True when there were more events than were read, so the numbers are a lower bound. */
  truncated: boolean;
  totals: { views: number; visitors: number; returning: number; signedIn: number; deploys: number; deployOk: number; deployFailed: number; deployers: number };
  daily: DayRow[];
  topPaths: { path: string; views: number }[];
  referrers: { host: string; views: number }[];
  viewsByFamily: { evm: number; solana: number; unknown: number };
  deploysByNetwork: { family: string; network: string; ok: number; failed: number }[];
  recentDeploys: { at: number; family: string; network: string; ok: boolean; ref: string | null; label: string | null; owner: string | null }[];
}

const dayKey = (t: number) => new Date(t).toISOString().slice(0, 10);
const top = <T extends { views: number }>(m: Map<string, number>, mk: (k: string, n: number) => T, n: number) =>
  [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([k, v]) => mk(k, v));

/** Pure: everything the admin charts show, worked out from raw events. Days are UTC days. */
export function buildAnalytics(events: EventDoc[], opts: { since: number; days: number; limit: number; now?: number }): AnalyticsReport {
  const now = opts.now ?? Date.now();
  const days = new Map<string, { views: number; visitors: Set<string>; deploys: number; failed: number }>();
  for (let t = Math.floor(opts.since / 86400_000) * 86400_000; t <= now; t += 86400_000) days.set(dayKey(t), { views: 0, visitors: new Set(), deploys: 0, failed: 0 });

  const visitors = new Set<string>();
  const visitorDays = new Map<string, Set<string>>();
  const signedIn = new Set<string>();
  const deployers = new Set<string>();
  const paths = new Map<string, number>();
  const refs = new Map<string, number>();
  const byNet = new Map<string, { family: string; network: string; ok: number; failed: number }>();
  const fam = { evm: 0, solana: 0, unknown: 0 };
  let views = 0, deployOk = 0, deployFailed = 0;
  const recent: AnalyticsReport["recentDeploys"] = [];

  for (const e of events) {
    if (e.at < opts.since) continue;
    const d = dayKey(e.at);
    const row = days.get(d) ?? { views: 0, visitors: new Set<string>(), deploys: 0, failed: 0 };
    days.set(d, row);
    if (e.owner) signedIn.add(e.owner);
    if (e.kind === "pageview") {
      views++;
      row.views++;
      row.visitors.add(e.visitor);
      visitors.add(e.visitor);
      const vd = visitorDays.get(e.visitor) ?? new Set();
      vd.add(d);
      visitorDays.set(e.visitor, vd);
      paths.set(e.path ?? "/", (paths.get(e.path ?? "/") ?? 0) + 1);
      if (e.referrer) refs.set(e.referrer, (refs.get(e.referrer) ?? 0) + 1);
      fam[e.family ?? "unknown"]++;
    } else {
      row.deploys++;
      deployers.add(e.owner ?? e.visitor);
      const net = e.network ?? "unknown";
      const key = `${e.family}:${net}`;
      const n = byNet.get(key) ?? { family: e.family ?? "unknown", network: net, ok: 0, failed: 0 };
      if (e.ok) { deployOk++; n.ok++; } else { deployFailed++; row.failed++; n.failed++; }
      byNet.set(key, n);
      if (recent.length < 25) recent.push({ at: e.at, family: e.family ?? "unknown", network: net, ok: !!e.ok, ref: e.ref, label: e.label, owner: e.owner });
    }
  }

  return {
    days: opts.days,
    since: opts.since,
    truncated: events.length >= opts.limit,
    totals: {
      views, visitors: visitors.size,
      returning: [...visitorDays.values()].filter((s) => s.size > 1).length,
      signedIn: signedIn.size,
      deploys: deployOk + deployFailed, deployOk, deployFailed, deployers: deployers.size,
    },
    daily: [...days.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, r]) => ({ day, views: r.views, visitors: r.visitors.size, deploys: r.deploys, deployFailed: r.failed })),
    topPaths: top(paths, (path, views) => ({ path, views }), 10),
    referrers: top(refs, (host, views) => ({ host, views }), 10),
    viewsByFamily: fam,
    deploysByNetwork: [...byNet.values()].sort((a, b) => b.ok + b.failed - (a.ok + a.failed)),
    recentDeploys: recent,
  };
}
