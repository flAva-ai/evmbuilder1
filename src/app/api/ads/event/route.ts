import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/server/mongo-db";
import { assertSameOrigin, jsonError, readJson, requireConfigured } from "@/server/http";
import { allow } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Counts one view of a house ad: { id }. Limited per IP so the numbers can't be pumped from one place. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    requireConfigured();
    const b = (await readJson(req)) as { id?: unknown } | null;
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
    if (typeof b?.id !== "string" || b.id.length > 64) return NextResponse.json({ ok: false }, { status: 400 });
    if (allow(`ad-view:${ip}`, 120, 3_600_000) && allow(`ad-view:${ip}:${b.id}`, 20, 3_600_000)) await (await getDb()).bumpAd(b.id, "impressions");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
