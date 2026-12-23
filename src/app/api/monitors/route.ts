import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { readJson, withUser } from "@/server/http";
import { MONITOR_LIMITS, effectivePlan } from "@/server/plans";
import { parseMonitorInput } from "@/server/monitor";
import { allow } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = (req: NextRequest) =>
  withUser(req, async (db, owner) => {
    const user = await db.upsertUser(owner, Date.now(), false);
    const [monitors, alerts] = await Promise.all([db.listMonitors(owner), db.listAlerts(owner, 50)]);
    return NextResponse.json({ monitors, alerts, limit: MONITOR_LIMITS[effectivePlan(user)] });
  });

export const POST = (req: NextRequest) =>
  withUser(req, async (db, owner) => {
    if (!allow(`monitor-create:${owner}`, 20, 60_000)) throw new HttpError(429, "Too many requests. Wait a moment.");
    const input = await parseMonitorInput(await readJson(req));
    const user = await db.upsertUser(owner, Date.now(), false);
    const limit = MONITOR_LIMITS[effectivePlan(user)];
    if ((await db.countMonitors(owner)) >= limit) throw new HttpError(402, `Your plan includes ${limit} monitors. Delete one or upgrade to add more.`, "monitor_limit");
    const doc = { _id: randomUUID(), owner, ...input, enabled: true, createdAt: Date.now(), state: {} };
    await db.insertMonitor(doc);
    return NextResponse.json(doc, { status: 201 });
  });
