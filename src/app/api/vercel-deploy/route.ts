import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, withMetered } from "@/server/http";
import { createDeployment, parseVercelInput } from "@/server/vercel-deploy";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Starts a Vercel deployment. The token is used for this request only: it is not stored or logged. */
export const POST = (req: NextRequest) =>
  withMetered(req, "vercel_deploy", async () => {
    try {
      const input = parseVercelInput((await readJson(req)) as Record<string, unknown>);
      return NextResponse.json(await createDeployment(input));
    } catch (e) {
      return jsonError(e);
    }
  });
