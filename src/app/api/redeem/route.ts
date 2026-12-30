import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { readJson, withUser } from "@/server/http";
import { redeemProCode } from "@/server/pro-codes";
import { allow } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Redeems a Pro code for the signed-in account: { code }. */
export const POST = (req: NextRequest) =>
  withUser(req, async (db, owner) => {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
    if (!allow(`redeem:${owner}`, 10, 3_600_000) || !allow(`redeem-ip:${ip}`, 40, 3_600_000)) throw new HttpError(429, "Too many attempts. Try again later.");
    const body = (await readJson(req)) as { code?: unknown } | null;
    return NextResponse.json(await redeemProCode(db, owner, body?.code));
  });
