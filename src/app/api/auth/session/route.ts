import { NextRequest, NextResponse } from "next/server";
import { accountsConfigured } from "@/server/config";
import { currentUser } from "@/server/http";
import { isAdmin } from "@/server/plans";

export const dynamic = "force-dynamic";

export function GET(req: NextRequest) {
  return NextResponse.json({ configured: accountsConfigured(), address: currentUser(req), admin: isAdmin(currentUser(req)) });
}
