import { NextRequest, NextResponse } from "next/server";
import { accountsConfigured } from "@/server/config";
import { currentUser } from "@/server/http";
import { isAdmin } from "@/server/plans";
import { getDb } from "@/server/mongo-db";
import { emailSignInAvailable } from "@/server/email-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const configured = accountsConfigured();
  let address = currentUser(req);
  let admin = isAdmin(address);
  let suspended = false;
  if (address) {
    // A suspended account is treated as signed out; admins added from /admin are looked up here.
    try {
      const user = await (await getDb()).getUser(address);
      if (user?.suspended && !isAdmin(address)) {
        suspended = true;
        address = null;
        admin = false;
      } else if (user?.admin) admin = true;
    } catch {
      /* the database is down: fall back to the sign-in cookie alone */
    }
  }
  return NextResponse.json({ configured, address, admin, ...(suspended ? { suspended: true } : {}), emailSignIn: configured && emailSignInAvailable() });
}
