import { NextRequest, NextResponse } from "next/server";
import { withUser } from "@/server/http";
import { usageSummary } from "@/server/usage-service";

export const dynamic = "force-dynamic";

/** The signed-in user's own usage this month against their plan. */
export const GET = (req: NextRequest) => withUser(req, async (db, owner) => NextResponse.json(await usageSummary(db, owner)));
