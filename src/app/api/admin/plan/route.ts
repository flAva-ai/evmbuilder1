import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { readJson, withAdmin } from "@/server/http";
import { isOwnerKey } from "@/server/session";

export const dynamic = "force-dynamic";

/**
 * Sets an account's plan by hand: { owner, plan: "free" | "pro", days?: number }. This is the switch a payment
 * provider's webhook will flip later; until then you can grant Pro to anyone from /admin.
 */
export const POST = (req: NextRequest) =>
  withAdmin(req, async (db) => {
    const b = (await readJson(req)) as { owner?: unknown; plan?: unknown; days?: unknown } | null;
    if (!b || typeof b.owner !== "string" || !isOwnerKey(b.owner)) throw new HttpError(400, "owner must be an account key.");
    if (b.plan !== "free" && b.plan !== "pro") throw new HttpError(400, "plan must be free or pro.");
    let until: number | null = null;
    if (b.plan === "pro" && b.days !== undefined && b.days !== null) {
      const d = Number(b.days);
      if (!Number.isFinite(d) || d < 1 || d > 3650) throw new HttpError(400, "days must be between 1 and 3650.");
      until = Date.now() + Math.floor(d) * 86400_000;
    }
    if (!(await db.setPlan(b.owner, b.plan, until))) throw new HttpError(404, "No such account (it must have signed in at least once).");
    return NextResponse.json({ owner: b.owner, plan: b.plan, planUntil: until });
  });
