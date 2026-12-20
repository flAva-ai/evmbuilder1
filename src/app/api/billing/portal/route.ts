import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { withUser } from "@/server/http";
import { createPortal } from "@/server/stripe";

export const dynamic = "force-dynamic";

/** The payment provider's page for changing card, viewing invoices or cancelling. */
export const POST = (req: NextRequest) =>
  withUser(req, async (db, owner) => {
    const user = await db.upsertUser(owner, Date.now(), false);
    if (!user.stripeCustomerId) throw new HttpError(404, "There's no subscription on this account yet.");
    const origin = req.headers.get("origin") ?? req.nextUrl.origin;
    return NextResponse.json({ url: await createPortal(user.stripeCustomerId, origin) });
  });
