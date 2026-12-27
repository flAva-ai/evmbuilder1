import { NextRequest, NextResponse } from "next/server";
import { readJson, withUser } from "@/server/http";
import { allow } from "@/server/rate-limit";
import { HttpError } from "@/server/flows-service";
import { createTeam, listTeams } from "@/server/teams";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = (req: NextRequest) => withUser(req, async (db, owner) => NextResponse.json(await listTeams(db, owner)));

export const POST = (req: NextRequest) =>
  withUser(req, async (db, owner) => {
    if (!allow(`team-create:${owner}`, 10, 60_000)) throw new HttpError(429, "Too many requests. Wait a moment.");
    const t = await createTeam(db, owner, await readJson(req));
    return NextResponse.json({ id: t._id, name: t.name }, { status: 201 });
  });
