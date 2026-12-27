import { NextRequest, NextResponse } from "next/server";
import { withUser } from "@/server/http";
import { deleteTeam, teamDetail } from "@/server/teams";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const GET = (req: NextRequest, { params }: Ctx) => withUser(req, async (db, owner) => NextResponse.json(await teamDetail(db, owner, (await params).id)));
export const DELETE = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => {
    await deleteTeam(db, owner, (await params).id);
    return NextResponse.json({ ok: true });
  });
