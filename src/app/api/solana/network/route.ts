import { NextRequest, NextResponse } from "next/server";
import { getSolanaConfig } from "@/lib/solana/config";

export async function GET(req: NextRequest) {
  try {
    const network = req.nextUrl.searchParams.get("network");
    const config = getSolanaConfig(network);

    return NextResponse.json({
      success: true,
      network: config.network,
      rpcConfigured: true,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid network" },
      { status: 400 }
    );
  }
}