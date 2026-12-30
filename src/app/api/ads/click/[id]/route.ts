import { NextRequest, NextResponse } from "next/server";
import { accountsConfigured } from "@/server/config";
import { getDb } from "@/server/mongo-db";
import { allow } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Counts a click on a house ad, then sends the visitor to the ad's saved link (never to an address from the request). */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!accountsConfigured() || id.length > 64) return NextResponse.redirect(new URL("/", req.nextUrl.origin));
  const db = await getDb();
  const ad = await db.getAd(id);
  if (!ad) return NextResponse.redirect(new URL("/", req.nextUrl.origin));
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  if (allow(`ad-click:${ip}:${id}`, 10, 3_600_000)) await db.bumpAd(id, "clicks");
  return NextResponse.redirect(ad.linkUrl, { status: 302, headers: { "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" } });
}
