import { NextRequest, NextResponse } from "next/server";
import { withAdmin } from "@/server/http";
import { FEATURES, effectivePlan, isAdmin, type Feature } from "@/server/plans";
import { loadSettings } from "@/server/settings";

export const dynamic = "force-dynamic";

const csvCell = (v: unknown) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // never let a cell be read as a spreadsheet formula
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";

/**
 * Usage for the whole site. ?days=30 (1–365). ?format=csv gives one row per account and feature;
 * add &events=1 for the raw call log (up to 20,000 newest calls).
 */
export const GET = (req: NextRequest) =>
  withAdmin(req, async (db) => {
    const q = req.nextUrl.searchParams;
    const days = Math.min(365, Math.max(1, Math.floor(Number(q.get("days"))) || 30));
    const since = Date.now() - days * 86400_000;
    const now = Date.now();

    if (q.get("format") === "csv") {
      const events = q.get("events") === "1";
      const body = events
        ? csv([["time", "account", "feature", "status", "ms", "model", "input_tokens", "output_tokens", "ai_cost_usd"], ...(await db.usageEvents({ since, limit: 20000 })).map((e) => [new Date(e.at).toISOString(), e.owner, e.feature, e.status, e.ms, e.meta?.model ?? "", e.meta?.inTok ?? "", e.meta?.outTok ?? "", e.meta?.usd ?? ""])])
        : csv([["account", "feature", "ok", "errors", "ai_cost_usd", "last_used"], ...(await db.usageReport(since)).map((r) => [r.owner, r.feature, r.ok, r.errors, r.usd.toFixed(4), new Date(r.lastAt).toISOString()])]);
      return new NextResponse(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="flava-usage-${events ? "events" : "summary"}-${days}d.csv"`, "Cache-Control": "no-store" } });
    }

    const limits = (await loadSettings(db)).limits;
    const [users, report, recent] = await Promise.all([db.listUsers(1000), db.usageReport(since), db.usageEvents({ since, limit: 100 })]);
    const perUser = new Map<string, { calls: number; errors: number; byFeature: Record<string, number>; lastAt: number; usd: number }>();
    let totalUsd = 0;
    const totals: Record<string, number> = {};
    for (const r of report) {
      const u = perUser.get(r.owner) ?? { calls: 0, errors: 0, byFeature: {}, lastAt: 0, usd: 0 };
      u.usd += r.usd;
      totalUsd += r.usd;
      u.calls += r.ok;
      u.errors += r.errors;
      u.byFeature[r.feature] = (u.byFeature[r.feature] ?? 0) + r.ok;
      u.lastAt = Math.max(u.lastAt, r.lastAt);
      perUser.set(r.owner, u);
      totals[r.feature] = (totals[r.feature] ?? 0) + r.ok;
    }
    return NextResponse.json({
      days,
      since,
      features: Object.fromEntries((Object.keys(FEATURES) as Feature[]).map((f) => [f, { label: FEATURES[f], free: limits.free[f], pro: limits.pro[f] }])),
      totals,
      totalUsd,
      users: users.map((u) => ({ owner: u._id, family: u.family, email: u.family === "email" ? u.address : null, admin: isAdmin(u._id) || !!u.admin, envAdmin: isAdmin(u._id), suspended: !!u.suspended, plan: effectivePlan(u, now), storedPlan: u.plan, planUntil: u.planUntil, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt, loginCount: u.loginCount, ...(perUser.get(u._id) ?? { calls: 0, errors: 0, byFeature: {}, lastAt: 0, usd: 0 }) })),
      recent,
    });
  });
