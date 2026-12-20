import { NextRequest, NextResponse } from "next/server";
import { deleteFlow, getFlow, renameFlow, replaceFlow } from "@/server/flows-service";
import { readJson, withUser } from "@/server/http";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const GET = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => NextResponse.json(await getFlow(db, owner, (await params).id)));

export const PUT = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => NextResponse.json(await replaceFlow(db, owner, (await params).id, await readJson(req))));

export const PATCH = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => {
    await renameFlow(db, owner, (await params).id, await readJson(req));
    return NextResponse.json({ ok: true });
  });

export const DELETE = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => {
    await deleteFlow(db, owner, (await params).id);
    return NextResponse.json({ ok: true });
  });
