import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { anonymizeIp, getClientIp, lookupGeo } from "@/lib/analytics";

export const runtime = "nodejs";

type TrackBody = {
  eventType?: "page_view" | "builder_event" | "transaction";
  websiteId?: string;
  visitorId?: string;
  sessionId?: string;
  page?: string;
  referrer?: string;
  eventName?: string;
  properties?: Record<string, unknown>;
  transaction?: {
    chain?: "avalanche" | "solana" | string;
    network?: string;
    walletAddress?: string;
    contractAddress?: string;
    transactionHash?: string;
    status?: "submitted" | "confirmed" | "failed" | string;
  };
};

const safeString = (value: unknown, max = 300) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

export async function POST(request: NextRequest) {
  const expectedSecret = process.env.ANALYTICS_INGEST_SECRET;
  if (expectedSecret && request.headers.get("x-analytics-secret") !== expectedSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: TrackBody;
  try {
    body = (await request.json()) as TrackBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const eventType = body.eventType || "page_view";
  if (!["page_view", "builder_event", "transaction"].includes(eventType)) {
    return NextResponse.json({ error: "Unsupported eventType" }, { status: 400 });
  }

  const websiteId = safeString(body.websiteId || "flava", 80);
  const visitorId = safeString(body.visitorId, 120);
  const sessionId = safeString(body.sessionId, 120);
  if (!visitorId || !sessionId) {
    return NextResponse.json({ error: "visitorId and sessionId are required" }, { status: 400 });
  }

  const ip = getClientIp(request);
  const geo = ip ? await lookupGeo(ip) : null;
  const now = new Date();

  const event: Record<string, unknown> = {
    websiteId,
    visitorId,
    sessionId,
    eventType,
    page: safeString(body.page, 500),
    referrer: safeString(body.referrer, 500),
    eventName: safeString(body.eventName, 100),
    properties: body.properties && typeof body.properties === "object" ? body.properties : {},
    geo,
    ipHash: ip ? anonymizeIp(ip) : null,
    createdAt: now,
  };

  if (eventType === "transaction") {
    const tx = body.transaction;
    if (!tx?.transactionHash || !tx.walletAddress) {
      return NextResponse.json({ error: "transactionHash and walletAddress are required for transaction events" }, { status: 400 });
    }
    event.transaction = {
      chain: safeString(tx.chain, 40),
      network: safeString(tx.network, 80),
      walletAddress: safeString(tx.walletAddress, 160),
      contractAddress: safeString(tx.contractAddress, 160),
      transactionHash: safeString(tx.transactionHash, 200),
      status: safeString(tx.status || "submitted", 30),
      verified: false,
    };
  }

  try {
    const db = await getDb();
    const result = await db.collection("analytics_events").insertOne(event);
    return NextResponse.json({ ok: true, eventId: result.insertedId.toString(), geo });
  } catch (error) {
    console.error("Analytics event insert failed", error);
    return NextResponse.json({ error: "Could not store analytics event" }, { status: 500 });
  }
}
