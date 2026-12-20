import { NextRequest, NextResponse } from "next/server";
import { createFlow, listFlows } from "@/server/flows-service";
import { readJson, withUser } from "@/server/http";

export const dynamic = "force-dynamic";

export const GET = (req: NextRequest) => withUser(req, async (db, owner) => NextResponse.json(await listFlows(db, owner)));

export const POST = (req: NextRequest) =>
  withUser(req, async (db, owner) => NextResponse.json(await createFlow(db, owner, await readJson(req)), { status: 201 }));
