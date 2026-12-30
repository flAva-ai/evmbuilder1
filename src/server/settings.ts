<<<<<<< HEAD
<<<<<<< HEAD
import { AD_PLACEMENTS, type AdOrder, type AdPlacement, type FlowDb, type Plan, type SettingsDoc } from "./flow-db";
=======
import type { FlowDb, Plan, SettingsDoc } from "./flow-db";
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
import type { FlowDb, Plan, SettingsDoc } from "./flow-db";
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
import { FEATURES, PLAN_LIMITS, MONITOR_LIMITS, DEPLOYMENT_LIMITS, isFeature, type Feature } from "./plans";
import { CHAIN_BY_KEY, applyChainOverrides } from "@/lib/chains";
import { HttpError } from "./flows-service";
import { assertPublicHttps } from "./explorer-verify";

/** Settings with every gap filled from the built-in defaults. */
export interface Resolved {
  limits: Record<Plan, Record<Feature, number | null>>;
  monitors: Record<Plan, number>;
  deployments: Record<Plan, number>;
  chains: NonNullable<SettingsDoc["chains"]>;
  site: { signupsOpen: boolean; maintenance: boolean; banner: string; bannerLevel: "info" | "warning" };
<<<<<<< HEAD
<<<<<<< HEAD
  ads: ResolvedAds;
  raw: SettingsDoc | null;
}

export interface ResolvedAds {
  enabled: boolean;
  google: { enabled: boolean; publisherId: string; consentConfirmed: boolean; slots: Partial<Record<AdPlacement, string>> };
  placements: Record<AdPlacement, { enabled: boolean; order: AdOrder }>;
  interstitial: { minMinutesBetween: number; maxPerSession: number };
}
export const PUBLISHER_RE = /^ca-pub-\d{10,20}$/;
export const SLOT_RE = /^\d{6,20}$/;
const ORDERS: AdOrder[] = ["house-first", "google-first", "house-only", "google-only"];

function resolveAds(a: SettingsDoc["ads"]): ResolvedAds {
  const placements = Object.fromEntries(AD_PLACEMENTS.map((p) => [p, { enabled: a?.placements?.[p]?.enabled !== false, order: a?.placements?.[p]?.order ?? "house-first" }])) as ResolvedAds["placements"];
  return {
    enabled: a?.enabled === true,
    google: { enabled: a?.google?.enabled === true, publisherId: a?.google?.publisherId ?? "", consentConfirmed: a?.google?.consentConfirmed === true, slots: a?.google?.slots ?? {} },
    placements,
    interstitial: { minMinutesBetween: a?.interstitial?.minMinutesBetween ?? 10, maxPerSession: a?.interstitial?.maxPerSession ?? 3 },
  };
}

=======
  raw: SettingsDoc | null;
}

>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
  raw: SettingsDoc | null;
}

>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
export function resolve(doc: SettingsDoc | null): Resolved {
  const limits = { free: { ...PLAN_LIMITS.free }, pro: { ...PLAN_LIMITS.pro } } as Resolved["limits"];
  for (const plan of ["free", "pro"] as const) {
    for (const [f, v] of Object.entries(doc?.planLimits?.[plan] ?? {})) if (isFeature(f)) limits[plan][f] = v;
  }
  return {
    limits,
    monitors: { free: doc?.monitorLimits?.free ?? MONITOR_LIMITS.free, pro: doc?.monitorLimits?.pro ?? MONITOR_LIMITS.pro },
    deployments: { free: doc?.deploymentLimits?.free ?? DEPLOYMENT_LIMITS.free, pro: doc?.deploymentLimits?.pro ?? DEPLOYMENT_LIMITS.pro },
    chains: doc?.chains ?? {},
    site: { signupsOpen: doc?.site?.signupsOpen !== false, maintenance: doc?.site?.maintenance === true, banner: doc?.site?.banner ?? "", bannerLevel: doc?.site?.bannerLevel === "warning" ? "warning" : "info" },
<<<<<<< HEAD
<<<<<<< HEAD
    ads: resolveAds(doc?.ads),
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
    raw: doc,
  };
}

const TTL_MS = 10_000;
const g = globalThis as unknown as { __afbSettings?: { at: number; value: Resolved } };

/** Settings are read on most requests, so each server process keeps them for a few seconds. Saving clears the copy on that process. */
export async function loadSettings(db: FlowDb, now = Date.now()): Promise<Resolved> {
  const hit = g.__afbSettings;
  if (hit && now - hit.at < TTL_MS) return hit.value;
  let value: Resolved;
  try {
    value = resolve(await db.getSettings());
  } catch (e) {
    console.error("settings load failed", e);
    return hit?.value ?? resolve(null); // never let a settings problem take the site down
  }
  applyChainOverrides(value.chains);
  g.__afbSettings = { at: now, value };
  return value;
}
export function clearSettingsCache() {
  g.__afbSettings = undefined;
}

const int = (v: unknown, what: string, max = 10_000_000): number => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > max) throw new HttpError(400, `${what} must be a whole number from 0 to ${max.toLocaleString("en-US")}.`);
  return n;
};

/** Checks what the admin sent and returns the document to store. Throws a plain 400 on anything odd. */
export async function validateSettings(input: unknown, by: string, now = Date.now()): Promise<SettingsDoc> {
  const b = input as Record<string, unknown> | null;
  if (!b || typeof b !== "object") throw new HttpError(400, "Send the settings as JSON.");
  const out: SettingsDoc = { _id: "settings", updatedAt: now, updatedBy: by };

  if (b.planLimits !== undefined) {
    const pl = b.planLimits as Record<string, Record<string, unknown>>;
    out.planLimits = {};
    for (const plan of ["free", "pro"] as const) {
      const row = pl?.[plan];
      if (row === undefined) continue;
      if (!row || typeof row !== "object") throw new HttpError(400, `Limits for ${plan} are invalid.`);
      const clean: Record<string, number | null> = {};
      for (const [f, v] of Object.entries(row)) {
        if (!isFeature(f)) throw new HttpError(400, `Unknown feature "${f}".`);
        clean[f] = v === null || v === "" ? null : int(v, `${FEATURES[f]} limit`);
      }
      out.planLimits[plan] = clean;
    }
  }
  for (const key of ["monitorLimits", "deploymentLimits"] as const) {
    if (b[key] === undefined) continue;
    const row = b[key] as Record<string, unknown>;
    out[key] = {};
    for (const plan of ["free", "pro"] as const) if (row?.[plan] !== undefined) out[key]![plan] = int(row[plan], `${key === "monitorLimits" ? "Monitor" : "Deployment"} limit`, 100_000);
  }
  if (b.chains !== undefined) {
    const ch = b.chains as Record<string, Record<string, unknown>>;
    out.chains = {};
    for (const [k, v] of Object.entries(ch ?? {})) {
      if (!CHAIN_BY_KEY[k]) throw new HttpError(400, `Unknown chain "${k}".`);
      const o: NonNullable<SettingsDoc["chains"]>[string] = {};
      if (v?.enabled !== undefined) o.enabled = v.enabled !== false;
      if (typeof v?.rpcUrl === "string" && v.rpcUrl.trim()) {
        const u = await assertPublicHttps(v.rpcUrl.trim(), `${k} RPC address`);
        if (u.username || u.password) throw new HttpError(400, "RPC addresses can't contain a username or password.");
        o.rpcUrl = v.rpcUrl.trim();
      }
      if (typeof v?.explorer === "string" && v.explorer.trim()) {
        const u = await assertPublicHttps(v.explorer.trim(), `${k} explorer address`);
        if (u.username || u.password) throw new HttpError(400, "Explorer addresses can't contain a username or password.");
        o.explorer = v.explorer.trim().replace(/\/+$/, "");
      }
      if (Object.keys(o).length) out.chains[k] = o;
    }
  }
  if (b.site !== undefined) {
    const s = b.site as Record<string, unknown>;
    out.site = {};
    if (s.signupsOpen !== undefined) out.site.signupsOpen = s.signupsOpen !== false;
    if (s.maintenance !== undefined) out.site.maintenance = s.maintenance === true;
    if (s.banner !== undefined) {
      if (typeof s.banner !== "string" || s.banner.length > 300) throw new HttpError(400, "The banner text must be 300 characters or fewer.");
      out.site.banner = s.banner.trim();
    }
    if (s.bannerLevel !== undefined) out.site.bannerLevel = s.bannerLevel === "warning" ? "warning" : "info";
  }
<<<<<<< HEAD
<<<<<<< HEAD
  if (b.ads !== undefined) out.ads = validateAds(b.ads);
  return out;
}

function validateAds(input: unknown): NonNullable<SettingsDoc["ads"]> {
  const a = input as Record<string, unknown> | null;
  if (!a || typeof a !== "object") throw new HttpError(400, "The ad settings are invalid.");
  const out: NonNullable<SettingsDoc["ads"]> = {};
  if (a.enabled !== undefined) out.enabled = a.enabled === true;
  if (a.google !== undefined) {
    const g = a.google as Record<string, unknown>;
    const publisherId = typeof g?.publisherId === "string" ? g.publisherId.trim() : "";
    if (publisherId && !PUBLISHER_RE.test(publisherId)) throw new HttpError(400, "The publisher ID should look like ca-pub-1234567890123456 (find it in AdSense under Account).");
    const slots: Partial<Record<AdPlacement, string>> = {};
    for (const [k, v] of Object.entries((g?.slots as Record<string, unknown>) ?? {})) {
      if (!(AD_PLACEMENTS as readonly string[]).includes(k)) throw new HttpError(400, `Unknown ad place "${k}".`);
      if (typeof v !== "string" || !v.trim()) continue;
      if (k === "interstitial") throw new HttpError(400, "Google ads can't be shown inside our own pop-up, so the pop-up place only shows your own ads.");
      if (!SLOT_RE.test(v.trim())) throw new HttpError(400, `The ad unit ID for "${k}" should be digits only, like 1234567890.`);
      slots[k as AdPlacement] = v.trim();
    }
    const enabled = g?.enabled === true;
    const consentConfirmed = g?.consentConfirmed === true;
    if (enabled && !publisherId) throw new HttpError(400, "Add your publisher ID before turning Google ads on.");
    if (enabled && !consentConfirmed) throw new HttpError(400, "Confirm that Google's consent message is set up before turning Google ads on. It is required for visitors in the UK and EU.");
    out.google = { enabled, publisherId, consentConfirmed, slots };
  }
  if (a.placements !== undefined) {
    out.placements = {};
    for (const [k, v] of Object.entries((a.placements as Record<string, { enabled?: unknown; order?: unknown }>) ?? {})) {
      if (!(AD_PLACEMENTS as readonly string[]).includes(k)) throw new HttpError(400, `Unknown ad place "${k}".`);
      const order = v?.order === undefined ? undefined : ORDERS.find((o) => o === v.order);
      if (v?.order !== undefined && !order) throw new HttpError(400, "Unknown ad order.");
      out.placements[k as AdPlacement] = { ...(v?.enabled !== undefined ? { enabled: v.enabled !== false } : {}), ...(order ? { order } : {}) };
    }
  }
  if (a.interstitial !== undefined) {
    const i = a.interstitial as Record<string, unknown>;
    out.interstitial = {};
    if (i?.minMinutesBetween !== undefined) out.interstitial.minMinutesBetween = int(i.minMinutesBetween, "Minutes between pop-ups", 1440);
    if (i?.maxPerSession !== undefined) out.interstitial.maxPerSession = int(i.maxPerSession, "Pop-ups per visit", 20);
  }
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
  return out;
}

/** Saves the settings document as sent: every section replaces the stored one; sections not sent are kept. */
export async function saveSettings(db: FlowDb, input: unknown, by: string) {
  const next = await validateSettings(input, by);
  const prev = (await db.getSettings()) ?? ({ _id: "settings" } as SettingsDoc);
  const merged: SettingsDoc = { ...prev, ...next };
<<<<<<< HEAD
<<<<<<< HEAD
  for (const k of ["planLimits", "monitorLimits", "deploymentLimits", "chains", "site", "ads"] as const) if (next[k] === undefined && prev[k] !== undefined) (merged as unknown as Record<string, unknown>)[k] = prev[k];
=======
  for (const k of ["planLimits", "monitorLimits", "deploymentLimits", "chains", "site"] as const) if (next[k] === undefined && prev[k] !== undefined) (merged as unknown as Record<string, unknown>)[k] = prev[k];
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
  for (const k of ["planLimits", "monitorLimits", "deploymentLimits", "chains", "site"] as const) if (next[k] === undefined && prev[k] !== undefined) (merged as unknown as Record<string, unknown>)[k] = prev[k];
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
  await db.putSettings(merged);
  clearSettingsCache();
  return loadSettings(db);
}
