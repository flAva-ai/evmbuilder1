import { NextRequest, NextResponse } from "next/server";
import { getSolanaConfig } from "@/lib/solana/config";
import { solanaRpc } from "@/lib/solana/rpc";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const network = req.nextUrl.searchParams.get("network");
    const config = getSolanaConfig(network);

    const [slot, version] = await Promise.all([
      solanaRpc<number>("getSlot", [], config.network),
      solanaRpc<Record<string, string>>(
        "getVersion",
        [],
        config.network
      ),
    ]);

    return NextResponse.json({
      success: true,
      network: config.network,
      slot,
      version,
      rpcConnected: true,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "RPC unavailable",
      },
      { status: 502 }
    );
  }
}