import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/server/mongo-db";
import { verifySignIn } from "@/server/auth-service";
import { assertMaySignIn } from "@/server/email-auth";
import { assertSameOrigin, jsonError, readJson, requireConfigured } from "@/server/http";
import { createSessionToken, sessionCookie } from "@/server/session";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    requireConfigured();
    const body = (await readJson(req)) as { nonce?: unknown; signature?: unknown };
    const db = await getDb();
    const address = await verifySignIn(db, body?.nonce, body?.signature);
    await assertMaySignIn(db, address);
    await db.upsertUser(address, Date.now(), true); // first sign-in creates the account; every one is counted
    const res = NextResponse.json({ address });
    res.cookies.set(sessionCookie(createSessionToken(address), process.env.NODE_ENV === "production"));
    return res;
  } catch (e) {
    return jsonError(e);
  }
}
