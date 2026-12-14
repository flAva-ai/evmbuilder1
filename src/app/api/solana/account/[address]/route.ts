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
        { error: "Invalid account address" },
        { status: 400 }
      );
    }

    const network = getNetwork(
      req.nextUrl.searchParams.get("network")
    );

    const account = await solanaRpc(
      "getAccountInfo",
      [
        address,
        {
          encoding: "base64",
          commitment: "confirmed",
        },
      ],
      network
    );

    return NextResponse.json({
      success: true,
      address,
      network,
      account,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Account lookup failed" },
      { status: 502 }
    );
  }
}