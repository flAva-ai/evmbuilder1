import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { parseDeploymentInput } from "@/server/deployments";
import { HttpError } from "@/server/flows-service";
import { readJson, withUser } from "@/server/http";
import { effectivePlan } from "@/server/plans";
import { loadSettings } from "@/server/settings";
import { allow } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = (req: NextRequest) =>
  withUser(req, async (db, owner) => {
    const user = await db.upsertUser(owner, Date.now(), false);
    const [deployments, monitors] = await Promise.all([db.listDeployments(owner), db.listMonitors(owner)]);
    // Only what the dashboard needs about monitors: how many watch each address.
    const watching: Record<string, number> = {};
    for (const m of monitors) watching[m.target.toLowerCase()] = (watching[m.target.toLowerCase()] ?? 0) + 1;
    return NextResponse.json({ deployments, watching, limit: (await loadSettings(db)).deployments[effectivePlan(user)] });
  });

export const POST = (req: NextRequest) =>
  withUser(req, async (db, owner) => {
    if (!allow(`deployment-add:${owner}`, 30, 60_000)) throw new HttpError(429, "Too many requests. Wait a moment.");
    const input = await parseDeploymentInput(await readJson(req));
    const user = await db.upsertUser(owner, Date.now(), false);
    const limit = (await loadSettings(db)).deployments[effectivePlan(user)];
    if ((await db.countDeployments(owner)) >= limit) throw new HttpError(402, `Your plan keeps ${limit} deployments on the dashboard. Remove one or upgrade to add more.`, "deployment_limit");
    const doc = await db.insertDeployment({ _id: randomUUID(), owner, ...input, createdAt: Date.now() });
    return NextResponse.json(doc, { status: 201 });
  });
