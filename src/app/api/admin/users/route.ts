import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { readJson, withAdmin } from "@/server/http";
import { isAdmin } from "@/server/plans";
import { isOwnerKey } from "@/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Changes one account: { owner, admin?: boolean, suspended?: boolean }. Plans are changed with /api/admin/plan.
 * Accounts listed in ADMIN_ACCOUNTS are permanent admins and can't be suspended, and you can't take your own admin
 * rights away or suspend yourself (so there is always someone who can get back in).
 */
export const POST = (req: NextRequest) =>
  withAdmin(req, async (db, me) => {
    const b = (await readJson(req)) as { owner?: unknown; admin?: unknown; suspended?: unknown } | null;
    if (!b || typeof b.owner !== "string" || !isOwnerKey(b.owner)) throw new HttpError(400, "owner must be an account key.");
    const flags: { admin?: boolean; suspended?: boolean } = {};
    if (b.admin !== undefined) {
      if (typeof b.admin !== "boolean") throw new HttpError(400, "admin must be true or false.");
      if (b.owner === me && !b.admin) throw new HttpError(400, "You can't remove your own admin rights.");
      if (isAdmin(b.owner) && !b.admin) throw new HttpError(400, "That account is listed in ADMIN_ACCOUNTS on the server, so it stays an admin. Remove it there instead.");
      flags.admin = b.admin;
    }
    if (b.suspended !== undefined) {
      if (typeof b.suspended !== "boolean") throw new HttpError(400, "suspended must be true or false.");
      if (b.suspended && b.owner === me) throw new HttpError(400, "You can't suspend your own account.");
      if (b.suspended && isAdmin(b.owner)) throw new HttpError(400, "Accounts listed in ADMIN_ACCOUNTS can't be suspended.");
      flags.suspended = b.suspended;
    }
    if (!Object.keys(flags).length) throw new HttpError(400, "Nothing to change.");
    if (!(await db.setUserFlags(b.owner, flags))) throw new HttpError(404, "No such account (it must have signed in at least once).");
    return NextResponse.json({ owner: b.owner, ...flags });
  });
