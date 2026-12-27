import { NextRequest, NextResponse } from "next/server";
import { readJson, withUser } from "@/server/http";
import { allow } from "@/server/rate-limit";
import { HttpError } from "@/server/flows-service";
import { joinTeam } from "@/server/teams";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const POST = (req: NextRequest) =>
  withUser(req, async (db, owner) => {
    // Codes are 144 random bits; the limit is only here to make guessing pointless.
    if (!allow(`team-join:${owner}`, 10, 60_000)) throw new HttpError(429, "Too many attempts. Wait a minute.");
    return NextResponse.json(await joinTeam(db, owner, await readJson(req)));
  });
