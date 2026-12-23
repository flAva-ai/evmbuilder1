import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { accountsConfigured } from "@/server/config";
import { assertSameOrigin, currentUser, jsonError, readJson } from "@/server/http";
import { allow } from "@/server/rate-limit";
import { deploymentStatus } from "@/server/vercel-deploy";

export const runtime = "nodejs";

/** Polling a build isn't metered (one deployment polls many times), but it needs a session and is rate limited. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const who = accountsConfigured() ? currentUser(req) : "open";
    if (!who) throw new HttpError(401, "Sign in with your wallet to use this.", "signin_required");
    if (!allow(`vdstatus:${who}`, 90, 60_000)) throw new HttpError(429, "Too many checks. Wait a moment.");
    const b = (await readJson(req)) as Record<string, unknown>;
    const token = typeof b.token === "string" ? b.token.trim().slice(0, 200) : "";
    if (!token) throw new HttpError(400, "Paste your Vercel token.");
    const teamId = typeof b.teamId === "string" && /^(team_)?[A-Za-z0-9]+$/.test(b.teamId.trim()) ? b.teamId.trim() : undefined;
    return NextResponse.json(await deploymentStatus(token, teamId, String(b.id ?? "")));
  } catch (e) {
    return jsonError(e);
  }
}
