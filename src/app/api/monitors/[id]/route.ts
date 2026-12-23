import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { readJson, withUser } from "@/server/http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => {
    const b = (await readJson(req)) as { enabled?: unknown };
    if (typeof b.enabled !== "boolean") throw new HttpError(400, "Say whether the monitor should be on or off.");
    if (!(await db.updateMonitor(owner, (await params).id, { enabled: b.enabled }))) throw new HttpError(404, "That monitor doesn't exist.");
    return NextResponse.json({ ok: true });
  });

export const DELETE = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => {
    if (!(await db.deleteMonitor(owner, (await params).id))) throw new HttpError(404, "That monitor doesn't exist.");
    return NextResponse.json({ ok: true });
  });
