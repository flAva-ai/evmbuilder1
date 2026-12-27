import { NextRequest, NextResponse } from "next/server";
import { readJson, withUser } from "@/server/http";
import { removeMember, setMemberRole } from "@/server/teams";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string; member: string }> };

export const PATCH = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => {
    const p = await params;
    await setMemberRole(db, owner, p.id, decodeURIComponent(p.member), await readJson(req));
    return NextResponse.json({ ok: true });
  });

export const DELETE = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => {
    const p = await params;
    await removeMember(db, owner, p.id, decodeURIComponent(p.member));
    return NextResponse.json({ ok: true });
  });
