import { NextResponse } from "next/server";
import { accountsConfigured } from "@/server/config";
import { getDb } from "@/server/mongo-db";
import { loadSettings, resolve } from "@/server/settings";

export const dynamic = "force-dynamic";

/** Public: the banner, maintenance and sign-up switches, and the chain overrides the browser must apply. */
export async function GET() {
  const s = accountsConfigured() ? await getDb().then((db) => loadSettings(db)).catch(() => resolve(null)) : resolve(null);
  return NextResponse.json({ ...s.site, chains: s.chains }, { headers: { "Cache-Control": "no-store" } });
}
