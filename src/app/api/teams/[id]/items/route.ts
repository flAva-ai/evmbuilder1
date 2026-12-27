import { NextRequest, NextResponse } from "next/server";
import { readJson, withUser } from "@/server/http";
import { allow } from "@/server/rate-limit";
import { HttpError } from "@/server/flows-service";
import { shareItem } from "@/server/teams";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const POST = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => {
    if (!allow(`team-share:${owner}`, 30, 60_000)) throw new HttpError(429, "Too many requests. Wait a moment.");
    return NextResponse.json(await shareItem(db, owner, (await params).id, await readJson(req)), { status: 201 });
  });
