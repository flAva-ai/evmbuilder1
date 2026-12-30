import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/server/mongo-db";
import { startEmailSignIn } from "@/server/email-auth";
import { assertSameOrigin, jsonError, readJson, requireConfigured } from "@/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Asks for a one-time sign-in link by email: { email }. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    requireConfigured();
    const body = (await readJson(req)) as { email?: unknown } | null;
    const host = req.headers.get("host") ?? req.nextUrl.host;
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
    const out = await startEmailSignIn(await getDb(), body?.email, `${req.nextUrl.protocol}//${host}`, ip);
    return NextResponse.json({ ok: true, ...out });
  } catch (e) {
    return jsonError(e);
  }
}
