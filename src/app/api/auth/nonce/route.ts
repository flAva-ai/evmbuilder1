import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/server/mongo-db";
import { issueNonce } from "@/server/auth-service";
import { jsonError, requireConfigured } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    requireConfigured();
    const address = req.nextUrl.searchParams.get("address") ?? "";
    const family = req.nextUrl.searchParams.get("family") === "solana" ? "solana" : "evm";
    const host = req.headers.get("host") ?? req.nextUrl.host;
    const origin = `${req.nextUrl.protocol}//${host}`;
    return NextResponse.json(await issueNonce(await getDb(), family, address, host, origin));
  } catch (e) {
    return jsonError(e);
  }
}
