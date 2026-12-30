import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { readJson, withAdmin } from "@/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = (req: NextRequest) =>
  withAdmin(req, async (db) => {
    const teams = await db.listTeams(200);
    const rows = await Promise.all(teams.map(async (t) => ({ id: t._id, name: t.name, createdBy: t.createdBy, createdAt: t.createdAt, members: (await db.listMembers(t._id)).length, items: await db.countItems(t._id) })));
    return NextResponse.json({ teams: rows });
  });

/** Deletes a team with everything shared in it: { id }. */
export const DELETE = (req: NextRequest) =>
  withAdmin(req, async (db) => {
    const b = (await readJson(req)) as { id?: unknown } | null;
    if (!b || typeof b.id !== "string" || !b.id) throw new HttpError(400, "Send { id }.");
    if (!(await db.getTeam(b.id))) throw new HttpError(404, "No such team.");
    await db.deleteTeam(b.id);
    return NextResponse.json({ id: b.id, deleted: true });
  });
