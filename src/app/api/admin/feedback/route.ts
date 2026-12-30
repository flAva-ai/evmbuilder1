import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { readJson, withAdmin } from "@/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = (req: NextRequest) => withAdmin(req, async (db) => NextResponse.json({ feedback: await db.listFeedback(500) }));

/** Marks one message done or new again: { id, status }. */
export const PATCH = (req: NextRequest) =>
  withAdmin(req, async (db) => {
    const b = (await readJson(req)) as { id?: unknown; status?: unknown } | null;
    if (typeof b?.id !== "string" || (b.status !== "new" && b.status !== "done")) throw new HttpError(400, "Send { id, status: \"new\" | \"done\" }.");
    if (!(await db.setFeedbackStatus(b.id, b.status))) throw new HttpError(404, "No such message.");
    return NextResponse.json({ id: b.id, status: b.status });
  });

/** Deletes one message: { id }. */
export const DELETE = (req: NextRequest) =>
  withAdmin(req, async (db) => {
    const b = (await readJson(req)) as { id?: unknown } | null;
    if (typeof b?.id !== "string") throw new HttpError(400, "Send { id }.");
    if (!(await db.deleteFeedback(b.id))) throw new HttpError(404, "No such message.");
    return NextResponse.json({ id: b.id, deleted: true });
  });
