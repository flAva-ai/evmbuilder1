import { NextRequest, NextResponse } from "next/server";
import { withUser } from "@/server/http";
import { getItem, removeItem } from "@/server/teams";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string; itemId: string }> };

export const GET = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => {
    const p = await params;
    return NextResponse.json(await getItem(db, owner, p.id, p.itemId));
  });

export const DELETE = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => {
    const p = await params;
    await removeItem(db, owner, p.id, p.itemId);
    return NextResponse.json({ ok: true });
  });
