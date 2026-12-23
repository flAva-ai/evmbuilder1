import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { withUser } from "@/server/http";
import { checkMonitor } from "@/server/monitor";
import { allow } from "@/server/rate-limit";
import { checkQuota, recordUsage } from "@/server/usage-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** "Check now": runs one of the caller's monitors immediately. Counts toward the monthly allowance. */
export const POST = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => {
    if (!allow(`monitor-check:${owner}`, 20, 60_000)) throw new HttpError(429, "Too many checks. Wait a moment.");
    const m = await db.getMonitor(owner, (await params).id);
    if (!m) throw new HttpError(404, "That monitor doesn't exist.");
    await checkQuota(db, owner, "monitor_check");
    const t0 = Date.now();
    const r = await checkMonitor(db, m);
    await recordUsage(db, owner, "monitor_check", r.error ? 502 : 200, Date.now() - t0);
    return NextResponse.json(r);
  });
