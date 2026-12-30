import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { readJson, withAdmin } from "@/server/http";
import { createAd, validateAd, type AdInput } from "@/server/ads";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = (req: NextRequest) => withAdmin(req, async (db) => NextResponse.json({ ads: await db.listAds(500) }));

/** Makes a house ad. */
export const POST = (req: NextRequest) => withAdmin(req, async (db) => NextResponse.json({ ad: await createAd(db, (await readJson(req)) as AdInput) }, { status: 201 }));

/** Edits a house ad: { id, ...fields to change }. */
export const PATCH = (req: NextRequest) =>
  withAdmin(req, async (db) => {
    const b = (await readJson(req)) as ({ id?: unknown } & AdInput) | null;
    if (typeof b?.id !== "string") throw new HttpError(400, "Send { id, ... }.");
    const fields = await validateAd(b, true);
    if (!(await db.updateAd(b.id, fields))) throw new HttpError(404, "No such ad.");
    return NextResponse.json({ ad: await db.getAd(b.id) });
  });

export const DELETE = (req: NextRequest) =>
  withAdmin(req, async (db) => {
    const b = (await readJson(req)) as { id?: unknown } | null;
    if (typeof b?.id !== "string") throw new HttpError(400, "Send { id }.");
    if (!(await db.deleteAd(b.id))) throw new HttpError(404, "No such ad.");
    return NextResponse.json({ id: b.id, deleted: true });
  });
