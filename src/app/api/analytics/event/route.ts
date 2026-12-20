import { NextRequest, NextResponse } from "next/server";
import { accountsConfigured } from "@/server/config";
import { assertSameOrigin, currentUser, jsonError, readJson } from "@/server/http";
import { getDb } from "@/server/mongo-db";
import { allow } from "@/server/rate-limit";
import { parseEvent } from "@/server/analytics";

export const dynamic = "force-dynamic";

/**
 * Page views and deployments reported by the browser. Public (visitors may not be signed in), same-site only,
 * rate limited per IP, and every field is validated. Always answers 204 so tracking can never break the page.
 * Deployment events are reported by the browser, so treat them as analytics, not as proof of a deployment.
 */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    if (!accountsConfigured()) return new NextResponse(null, { status: 204 }); // nowhere to store them
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
    if (!allow(`analytics:${ip}`, 120, 60_000)) return new NextResponse(null, { status: 204 });
    const body = await readJson(req);
    const ev = parseEvent(body, { owner: currentUser(req), userAgent: req.headers.get("user-agent"), siteHost: req.headers.get("host") });
    if (ev) await (await getDb()).insertEvent(ev);
    return new NextResponse(null, { status: 204 });
  } catch (e) {
    const r = jsonError(e);
    return r.status >= 500 ? new NextResponse(null, { status: 204 }) : r;
  }
}
