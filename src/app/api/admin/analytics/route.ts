import { NextRequest, NextResponse } from "next/server";
import { withAdmin } from "@/server/http";
import { buildAnalytics } from "@/server/analytics";

export const dynamic = "force-dynamic";

const LIMIT = 200_000;
const csvCell = (v: unknown) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Site analytics for admins. ?days=30 (1–365). ?format=csv gives one row per day. */
export const GET = (req: NextRequest) =>
  withAdmin(req, async (db) => {
    const q = req.nextUrl.searchParams;
    const days = Math.min(365, Math.max(1, Math.floor(Number(q.get("days"))) || 30));
    const since = Date.now() - days * 86400_000;
    const report = buildAnalytics(await db.eventsSince(since, LIMIT), { since, days, limit: LIMIT });
    if (q.get("format") === "csv") {
      const rows = [["day_utc", "page_views", "unique_visitors", "deployments", "failed_deployments"], ...report.daily.map((d) => [d.day, d.views, d.visitors, d.deploys, d.deployFailed])];
      return new NextResponse(rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n", { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="flava-analytics-${days}d.csv"`, "Cache-Control": "no-store" } });
    }
    return NextResponse.json(report);
  });
