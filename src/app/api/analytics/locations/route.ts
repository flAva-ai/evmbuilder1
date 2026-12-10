import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const expectedSecret = process.env.ANALYTICS_INGEST_SECRET;
  if (expectedSecret && request.headers.get("x-analytics-secret") !== expectedSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const websiteId = request.nextUrl.searchParams.get("websiteId") || "flava";
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

  try {
    const db = await getDb();
    const locations = await db.collection("analytics_events").aggregate([
      { $match: { websiteId, eventType: "page_view", createdAt: { $gte: since }, "geo.lat": { $exists: true }, "geo.lon": { $exists: true } } },
      { $group: {
        _id: {
          country: "$geo.country", countryCode: "$geo.countryCode",
          region: "$geo.region", city: "$geo.city", lat: "$geo.lat", lon: "$geo.lon",
        },
        visitors: { $addToSet: "$visitorId" },
        pageViews: { $sum: 1 },
        latestVisit: { $max: "$createdAt" },
      } },
      { $project: {
        _id: 0, country: "$_id.country", countryCode: "$_id.countryCode",
        region: "$_id.region", city: "$_id.city", lat: "$_id.lat", lon: "$_id.lon",
        visitors: { $size: "$visitors" }, pageViews: 1, latestVisit: 1,
      } },
      { $sort: { visitors: -1 } },
      { $limit: 500 },
    ]).toArray();

    const totals = await db.collection("analytics_events").aggregate([
      { $match: { websiteId, createdAt: { $gte: since } } },
      { $group: {
        _id: null,
        events: { $sum: 1 },
        visitors: { $addToSet: "$visitorId" },
        transactions: { $sum: { $cond: [{ $eq: ["$eventType", "transaction"] }, 1, 0] } },
      } },
      { $project: { _id: 0, events: 1, visitors: { $size: "$visitors" }, transactions: 1 } },
    ]).toArray();

    return NextResponse.json({
      locations,
      totals: totals[0] || { events: 0, visitors: 0, transactions: 0 },
      updatedAt: new Date().toISOString(),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Analytics locations query failed", error);
    return NextResponse.json({ error: "Could not load analytics locations" }, { status: 500 });
  }
}
