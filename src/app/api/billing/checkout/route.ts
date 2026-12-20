import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { withUser } from "@/server/http";
import { effectivePlan } from "@/server/plans";
import { createCheckout } from "@/server/stripe";

export const dynamic = "force-dynamic";

/** Starts a Pro subscription: returns the hosted checkout page URL for the signed-in account. */
export const POST = (req: NextRequest) =>
  withUser(req, async (db, owner) => {
    const user = await db.upsertUser(owner, Date.now(), false);
    if (effectivePlan(user) === "pro" && user.stripeSubscriptionId && !user.cancelAtPeriodEnd) {
      throw new HttpError(409, "You're already on Pro. Use Manage billing to change or cancel it.", "already_pro");
    }
    const origin = req.headers.get("origin") ?? req.nextUrl.origin;
    return NextResponse.json({ url: await createCheckout(owner, user.stripeCustomerId, origin) });
  });
