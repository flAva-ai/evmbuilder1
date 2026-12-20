import { NextRequest, NextResponse } from "next/server";
import { withMetered } from "@/server/http";
import { verifyRoundTrip } from "@/lib/solc-server";

export const runtime = "nodejs";

interface VerifyRequest {
  /** The Solidity the user pasted. */
  original: string;
  /** What the canvas nodes compile back to. */
  generated: string;
}

/**
 * Compiles the imported source and the code regenerated from its nodes, then
 * compares each contract's ABI and storage layout. Slow (two solc runs), so
 * the UI only calls it on demand.
 */
export const POST = (req: NextRequest) =>
  withMetered(req, "verify", async () => {
  try {
    const body = (await req.json()) as VerifyRequest;
    if (!body?.original || !body?.generated) {
      return NextResponse.json(
        { error: "Missing required fields: original, generated" },
        { status: 400 }
      );
    }
    return NextResponse.json(verifyRoundTrip(body.original, body.generated));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
});
