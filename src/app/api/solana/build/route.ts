import { NextRequest, NextResponse } from "next/server";
import { builderConfig, parseBuildFiles, sealId, startBuild } from "@/server/anchor-build";
import { readJson, withSolana } from "@/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Whether this server has a builder behind it. */
export const GET = (req: NextRequest) => withSolana(req, { anonymous: "allow" }, async () => NextResponse.json({ available: !!builderConfig() }));

export const POST = (req: NextRequest) =>
  withSolana(req, { anonymous: "deny", feature: "anchor_build" }, async ({ owner }) => {
    const body = (await readJson(req)) as { files?: unknown } | null;
    const files = parseBuildFiles(body?.files);
    const id = await startBuild(files);
    return NextResponse.json({ id: sealId(owner, id) }, { status: 202 });
  });
