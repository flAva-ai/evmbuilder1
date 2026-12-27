import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { readJson, withUser } from "@/server/http";
import { cancelInvite, createInvite } from "@/server/teams";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const POST = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => NextResponse.json(await createInvite(db, owner, (await params).id, await readJson(req)), { status: 201 }));

export const DELETE = (req: NextRequest, { params }: Ctx) =>
  withUser(req, async (db, owner) => {
    const code = req.nextUrl.searchParams.get("code") ?? "";
    if (!code) throw new HttpError(400, "Say which invitation to cancel.");
    await cancelInvite(db, owner, (await params).id, code);
    return NextResponse.json({ ok: true });
  });
