import { NextResponse } from "next/server";
import { FEATURES, PLAN_LIMITS, type Feature } from "@/server/plans";
import { paymentsEnabled } from "@/server/stripe";

export const dynamic = "force-dynamic";

/** Public: what each plan includes, for the pricing page. */
export async function GET() {
  const rows = (plan: "free" | "pro") => (Object.keys(FEATURES) as Feature[]).filter((f) => PLAN_LIMITS[plan][f] !== null).map((f) => ({ feature: f, label: FEATURES[f], limit: PLAN_LIMITS[plan][f] }));
  return NextResponse.json({
    paymentsEnabled: paymentsEnabled(),
    plans: [
      { id: "free", name: "Free", price: "$0", blurb: "Everything on the canvas, plus a taste of the AI and server features.", limits: rows("free") },
      { id: "pro", name: "Pro", price: process.env.PRO_PRICE_LABEL || "$15 / month", blurb: "For people building and shipping regularly.", limits: rows("pro") },
    ],
  });
}
