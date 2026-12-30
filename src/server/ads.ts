import { randomUUID } from "node:crypto";
import { AD_PLACEMENTS, type AdDoc, type AdPlacement, type FlowDb } from "./flow-db";
import { HttpError } from "./flows-service";
import { assertPublicHttps } from "./explorer-verify";
import type { Resolved } from "./settings";

export type Served =
  | { kind: "none" }
  | { kind: "house"; ad: { id: string; title: string; body: string; cta: string; imageUrl: string | null } }
  | { kind: "google"; publisherId: string; slotId: string };

const live = (a: AdDoc, p: AdPlacement, now: number) => a.enabled && a.placements.includes(p) && (a.startsAt === null || a.startsAt <= now) && (a.endsAt === null || a.endsAt > now);

/** Picks one of the admin's own ads, at random but weighted. */
export function pickHouse(ads: AdDoc[], p: AdPlacement, now: number, rand = Math.random): AdDoc | null {
  const pool = ads.filter((a) => live(a, p, now));
  const total = pool.reduce((n, a) => n + a.weight, 0);
  if (!pool.length || total <= 0) return null;
  let r = rand() * total;
  for (const a of pool) if ((r -= a.weight) < 0) return a;
  return pool[pool.length - 1];
}

/**
 * Decides what to show in one place. People on Pro never see ads. Google ads need the admin to have entered a
 * publisher ID, an ad unit for that place, and confirmed the consent message; they are never offered for the pop-up.
 */
export function serve(settings: Resolved, ads: AdDoc[], placement: AdPlacement, isPro: boolean, now = Date.now(), rand = Math.random): Served {
  const cfg = settings.ads;
  if (isPro || settings.site.maintenance || !cfg.enabled || !cfg.placements[placement].enabled) return { kind: "none" };
  const house = (): Served => {
    const a = pickHouse(ads, placement, now, rand);
    return a ? { kind: "house", ad: { id: a._id, title: a.title, body: a.body, cta: a.cta, imageUrl: a.imageUrl } } : { kind: "none" };
  };
  const google = (): Served => {
    const g = cfg.google;
    const slotId = g.slots[placement];
    return placement !== "interstitial" && g.enabled && g.consentConfirmed && g.publisherId && slotId ? { kind: "google", publisherId: g.publisherId, slotId } : { kind: "none" };
  };
  const order = cfg.placements[placement].order;
  const chain = order === "house-only" ? [house] : order === "google-only" ? [google] : order === "google-first" ? [google, house] : [house, google];
  for (const f of chain) {
    const r = f();
    if (r.kind !== "none") return r;
  }
  return { kind: "none" };
}

/** The ads.txt file Google asks for, built from the saved publisher ID. */
export function adsTxt(publisherId: string): string {
  return /^ca-pub-\d{10,20}$/.test(publisherId) ? `google.com, ${publisherId.replace("ca-", "")}, DIRECT, f08c47fec0942fa0\n` : "";
}

export interface AdInput {
  name?: unknown;
  title?: unknown;
  body?: unknown;
  cta?: unknown;
  linkUrl?: unknown;
  imageUrl?: unknown;
  placements?: unknown;
  weight?: unknown;
  enabled?: unknown;
  startsAt?: unknown;
  endsAt?: unknown;
}

const text = (v: unknown, what: string, min: number, max: number): string => {
  const s = typeof v === "string" ? v.trim() : "";
  if (s.length < min || s.length > max) throw new HttpError(400, min ? `${what} must be ${min} to ${max} characters.` : `${what} must be ${max} characters or fewer.`);
  return s;
};
const when = (v: unknown, what: string): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Date.parse(String(v));
  if (!Number.isFinite(n) || n < 0) throw new HttpError(400, `${what} isn't a valid date.`);
  return n;
};

/** Checks what the admin typed. Links and images must be public https addresses. `partial` lets an edit change only some fields. */
export async function validateAd(input: AdInput, partial = false): Promise<Partial<Omit<AdDoc, "_id" | "impressions" | "clicks" | "createdAt">>> {
  const out: Partial<Omit<AdDoc, "_id" | "impressions" | "clicks" | "createdAt">> = {};
  const has = (k: keyof AdInput) => !partial || input[k] !== undefined;
  if (has("name")) out.name = text(input.name, "The name", 1, 60);
  if (has("title")) out.title = text(input.title, "The headline", 1, 80);
  if (has("body")) out.body = text(input.body ?? "", "The text", 0, 200);
  if (has("cta")) out.cta = text(input.cta || "Learn more", "The button label", 1, 24);
  if (has("linkUrl")) {
    const u = await assertPublicHttps(text(input.linkUrl, "The link", 1, 500), "link address");
    if (u.username || u.password) throw new HttpError(400, "The link can't contain a username or password.");
    out.linkUrl = u.toString();
  }
  if (has("imageUrl")) {
    const raw = typeof input.imageUrl === "string" ? input.imageUrl.trim() : "";
    if (!raw) out.imageUrl = null;
    else {
      const u = await assertPublicHttps(raw, "image address");
      if (u.username || u.password) throw new HttpError(400, "The image address can't contain a username or password.");
      out.imageUrl = u.toString();
    }
  }
  if (has("placements")) {
    const p = Array.isArray(input.placements) ? input.placements : [];
    const ok = p.filter((x): x is AdPlacement => (AD_PLACEMENTS as readonly string[]).includes(x as string));
    if (!ok.length || ok.length !== p.length) throw new HttpError(400, "Pick at least one place for the ad to show.");
    out.placements = [...new Set(ok)];
  }
  if (has("weight")) {
    const w = input.weight === undefined || input.weight === "" ? 1 : Number(input.weight);
    if (!Number.isInteger(w) || w < 1 || w > 100) throw new HttpError(400, "Weight must be a whole number from 1 to 100.");
    out.weight = w;
  }
  if (has("enabled")) out.enabled = input.enabled !== false;
  if (has("startsAt")) out.startsAt = when(input.startsAt, "The start date");
  if (has("endsAt")) out.endsAt = when(input.endsAt, "The end date");
  if (out.startsAt != null && out.endsAt != null && out.endsAt <= out.startsAt) throw new HttpError(400, "The end date must be after the start date.");
  return out;
}

export async function createAd(db: FlowDb, input: AdInput, now = Date.now()): Promise<AdDoc> {
  const f = (await validateAd(input)) as Required<Awaited<ReturnType<typeof validateAd>>>;
  const doc: AdDoc = { _id: randomUUID(), ...f, impressions: 0, clicks: 0, createdAt: now };
  await db.insertAd(doc);
  return doc;
}
