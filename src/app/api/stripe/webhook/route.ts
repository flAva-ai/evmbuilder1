import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/server/http";
import { getDb } from "@/server/mongo-db";
import { HttpError } from "@/server/flows-service";
import { handleStripeEvent, stripeConfig, verifyStripeSignature } from "@/server/stripe";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Stripe calls this when a payment or subscription changes. The signature is the only credential, so it is checked first. */
export async function POST(req: NextRequest) {
  try {
    const cfg = stripeConfig();
    if (!cfg) throw new HttpError(503, "Payments aren't switched on.");
    const raw = await req.text();
    if (raw.length > 1_000_000) throw new HttpError(413, "Too large.");
    verifyStripeSignature(raw, req.headers.get("stripe-signature"), cfg.webhook);
    let ev: Parameters<typeof handleStripeEvent>[1];
    try {
      ev = JSON.parse(raw);
    } catch {
      throw new HttpError(400, "Invalid body.");
    }
    if (!ev || typeof ev.type !== "string" || typeof ev.created !== "number") throw new HttpError(400, "Invalid event.");
    const outcome = await handleStripeEvent(await getDb(), ev);
    return NextResponse.json({ received: true, outcome });
  } catch (e) {
    return jsonError(e);
  }
}
