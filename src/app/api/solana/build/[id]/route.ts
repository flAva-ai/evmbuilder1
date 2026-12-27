import { NextRequest, NextResponse } from "next/server";
import { buildStatus, openId } from "@/server/anchor-build";
import { withSolana } from "@/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const GET = (req: NextRequest, { params }: Ctx) =>
  withSolana(req, { anonymous: "deny", limits: { account: 120, ip: 120 } }, async ({ owner }) => NextResponse.json(await buildStatus(openId(owner, (await params).id))));
