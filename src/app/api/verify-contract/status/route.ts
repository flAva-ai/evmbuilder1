import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { accountsConfigured } from "@/server/config";
import { assertSameOrigin, currentUser, jsonError, readJson } from "@/server/http";
import { allow } from "@/server/rate-limit";
import { checkVerification } from "@/server/explorer-verify";
import { parseTarget, str } from "../target";

export const runtime = "nodejs";

/** Polling the explorer for a result isn't metered (one verification polls several times), but it needs a session and is rate limited. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const who = accountsConfigured() ? currentUser(req) : "open";
    if (!who) throw new HttpError(401, "Sign in with your wallet to use this.", "signin_required");
    if (!allow(`vstatus:${who}`, 60, 60_000)) throw new HttpError(429, "Too many checks. Wait a moment.");
    const b = (await readJson(req)) as Record<string, unknown>;
    const guid = str(b.guid, 200);
    if (!guid) throw new HttpError(400, "Missing verification id.");
    return NextResponse.json(await checkVerification(parseTarget(b), guid));
  } catch (e) {
    return jsonError(e);
  }
}
