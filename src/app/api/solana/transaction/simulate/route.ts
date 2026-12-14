import { NextRequest, NextResponse } from "next/server";
import { solanaRpc } from "@/lib/solana/rpc";
import { getNetwork } from "@/lib/solana/config";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (
      typeof body.transactionBase64 !== "string" ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(body.transactionBase64)
    ) {
      return NextResponse.json(
        { error: "A base64 transaction is required" },
        { status: 400 }
      );
    }

    const network = getNetwork(body.network);

    const result = await solanaRpc(
      "simulateTransaction",
      [
        body.transactionBase64,
        {
          encoding: "base64",
          commitment: "confirmed",
          sigVerify: body.sigVerify ?? false,
          replaceRecentBlockhash: body.sigVerify !== true,
        },
      ],
      network
    );

    return NextResponse.json({
      success: true,
      network,
      simulation: result,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Simulation failed" },
      { status: 502 }
    );
  }
}