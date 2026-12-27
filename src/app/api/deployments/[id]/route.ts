import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { readJson, withUser } from "@/server/http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => {
    const b = (await readJson(req)) as { label?: unknown };
    if (typeof b.label !== "string") throw new HttpError(400, "Give the new name.");
    if (!(await db.updateDeployment(owner, (await params).id, { label: b.label.trim().slice(0, 60) }))) throw new HttpError(404, "That deployment doesn't exist.");
    return NextResponse.json({ ok: true });
  });

export const DELETE = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => {
    if (!(await db.deleteDeployment(owner, (await params).id))) throw new HttpError(404, "That deployment doesn't exist.");
    return NextResponse.json({ ok: true });
  });
