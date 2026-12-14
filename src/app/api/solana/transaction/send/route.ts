import { NextRequest, NextResponse } from "next/server";
import { solanaRpc } from "@/lib/solana/rpc";
import { getNetwork } from "@/lib/solana/config";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (
      typeof body.signedTransactionBase64 !== "string" ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(body.signedTransactionBase64)
    ) {
      return NextResponse.json(
        { error: "A signed base64 transaction is required" },
        { status: 400 }
      );
    }

    const network = getNetwork(body.network);

    if (
      network === "mainnet-beta" &&
      body.confirmMainnet !== true
    ) {
      return NextResponse.json(
        { error: "Explicit Mainnet confirmation is required" },
        { status: 400 }
      );
    }

    const signature = await solanaRpc<string>(
      "sendTransaction",
      [
        body.signedTransactionBase64,
        {
          encoding: "base64",
          skipPreflight: false,
          preflightCommitment: "confirmed",
          maxRetries: 3,
        },
      ],
      network
    );

    return NextResponse.json({
      success: true,
      network,
      signature,
      submitted: true,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Transaction submission failed" },
      { status: 502 }
    );
  }
}