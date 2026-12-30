import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireConfigured } from "@/server/http";
import { getDb } from "@/server/mongo-db";
import { runDueMonitors } from "@/server/monitor";
import { loadSettings } from "@/server/settings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

function authorised(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(got);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The scheduled check of every enabled monitor. Vercel Cron calls this with `Authorization: Bearer $CRON_SECRET`;
 * any other scheduler can do the same. Without CRON_SECRET (16+ characters) the route refuses everyone.
 */
async function run(req: NextRequest) {
  try {
    if (!authorised(req)) return NextResponse.json({ error: "Not authorised." }, { status: 401 });
    requireConfigured();
    const db = await getDb();
    await loadSettings(db); // applies the admin's chain RPC overrides to this run
    return NextResponse.json(await runDueMonitors(db));
  } catch (e) {
    return jsonError(e);
  }
}
export const GET = run;
export const POST = run;
