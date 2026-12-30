import { NextRequest, NextResponse } from "next/server";
import { accountsConfigured } from "@/server/config";
import { currentUser } from "@/server/http";
import { getDb } from "@/server/mongo-db";
import { effectivePlan } from "@/server/plans";
import { loadSettings } from "@/server/settings";
import { serve } from "@/server/ads";
import { AD_PLACEMENTS, type AdPlacement } from "@/server/flow-db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NONE = { kind: "none" } as const;

/** Public: what ad (if any) to show in one place for this visitor. People on Pro get none. */
export async function GET(req: NextRequest) {
  const placement = req.nextUrl.searchParams.get("placement") as AdPlacement | null;
  if (!placement || !(AD_PLACEMENTS as readonly string[]).includes(placement) || !accountsConfigured()) return NextResponse.json(NONE, { headers: { "Cache-Control": "no-store" } });
  try {
    const db = await getDb();
    const settings = await loadSettings(db);
    if (!settings.ads.enabled) return NextResponse.json(NONE, { headers: { "Cache-Control": "no-store" } });
    const owner = currentUser(req);
    const user = owner ? await db.getUser(owner) : null;
    const isPro = !!user && effectivePlan(user) === "pro";
    const ads = isPro ? [] : await db.listAds(200);
    const served = serve(settings, ads, placement, isPro);
    return NextResponse.json(placement === "interstitial" && served.kind !== "none" ? { ...served, caps: settings.ads.interstitial } : served, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json(NONE, { headers: { "Cache-Control": "no-store" } }); // an ad problem must never break a page
  }
}
