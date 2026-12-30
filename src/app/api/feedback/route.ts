import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/server/mongo-db";
import { submitFeedback } from "@/server/feedback";
import { assertSameOrigin, currentUser, jsonError, readJson, requireConfigured } from "@/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Sends feedback: { kind, message, contact?, page?, family? }. Works signed out. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    requireConfigured();
    const body = (await readJson(req)) as Record<string, unknown> | null;
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
    await submitFeedback(await getDb(), body ?? {}, { owner: currentUser(req), ip, userAgent: req.headers.get("user-agent") ?? "" });
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}
