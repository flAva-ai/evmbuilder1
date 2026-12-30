import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/server/mongo-db";
import { assertMaySignIn, verifyEmailToken } from "@/server/email-auth";
import { assertSameOrigin, jsonError, readJson, requireConfigured } from "@/server/http";
import { createSessionToken, sessionCookie } from "@/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Spends the link's token and signs the person in: { token }. A POST, so mail scanners that only open links can't use it up. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    requireConfigured();
    const body = (await readJson(req)) as { token?: unknown } | null;
    const db = await getDb();
    const owner = await verifyEmailToken(db, body?.token);
    await assertMaySignIn(db, owner);
    await db.upsertUser(owner, Date.now(), true);
    const res = NextResponse.json({ address: owner });
    res.cookies.set(sessionCookie(createSessionToken(owner), process.env.NODE_ENV === "production"));
    return res;
  } catch (e) {
    return jsonError(e);
  }
}
