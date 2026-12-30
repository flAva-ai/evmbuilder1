import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { readJson, withAdmin } from "@/server/http";
import { createCodes, normalizeCode } from "@/server/pro-codes";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = (req: NextRequest) => withAdmin(req, async (db) => NextResponse.json({ codes: await db.listCodes(500) }));

/** Makes codes: { days, maxUses?, expiresInDays?, note?, count? | code? }. */
export const POST = (req: NextRequest) =>
  withAdmin(req, async (db, owner) => NextResponse.json({ codes: await createCodes(db, (await readJson(req)) as never, owner) }, { status: 201 }));

/** Turns a code off or on: { code, disabled }. */
export const PATCH = (req: NextRequest) =>
  withAdmin(req, async (db) => {
    const b = (await readJson(req)) as { code?: unknown; disabled?: unknown } | null;
    const code = normalizeCode(b?.code);
    if (!code || typeof b?.disabled !== "boolean") throw new HttpError(400, "Send { code, disabled }.");
    if (!(await db.setCodeDisabled(code, b.disabled))) throw new HttpError(404, "No such code.");
    return NextResponse.json({ code, disabled: b.disabled });
  });
