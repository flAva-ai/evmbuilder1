import { NextRequest, NextResponse } from "next/server";
import { solanaRpc, validAddress } from "@/lib/solana/rpc";
import { getNetwork } from "@/lib/solana/config";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ address: string }> }
) {
  try {
    const { address } = await context.params;

    if (!validAddress(address)) {
      return NextResponse.json(
        { error: "Invalid Solana wallet address" },
        { status: 400 }
      );
    }

    const network = getNetwork(
      req.nextUrl.searchParams.get("network")
    );

    const result = await solanaRpc<{ value: number }>(
      "getBalance",
      [address, { commitment: "confirmed" }],
      network
    );

    return NextResponse.json({
      success: true,
      address,
      network,
      lamports: result.value,
      sol: result.value / 1_000_000_000,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Balance lookup failed" },
      { status: 502 }
    );
  }
}