import { NextResponse } from "next/server";
import { FEATURES, type Feature } from "@/server/plans";
import { paymentsEnabled } from "@/server/stripe";
import { accountsConfigured } from "@/server/config";
import { getDb } from "@/server/mongo-db";
import { loadSettings, resolve } from "@/server/settings";

export const dynamic = "force-dynamic";

/** Public: what each plan includes, for the pricing page (reflects what the admin has set). */
export async function GET() {
  const s = accountsConfigured() ? await getDb().then((db) => loadSettings(db)).catch(() => resolve(null)) : resolve(null);
  const rows = (plan: "free" | "pro") => (Object.keys(FEATURES) as Feature[]).filter((f) => s.limits[plan][f] !== null).map((f) => ({ feature: f, label: FEATURES[f], limit: s.limits[plan][f] }));
  return NextResponse.json({
    paymentsEnabled: paymentsEnabled(),
    plans: [
      { id: "free", name: "Free", price: "$0", blurb: "Everything on the canvas, plus a taste of the AI and server features.", limits: rows("free") },
      { id: "pro", name: "Pro", price: process.env.PRO_PRICE_LABEL || "$15 / month", blurb: "For people building and shipping regularly.", limits: rows("pro") },
    ],
  });
}
