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
        { error: "Invalid program address" },
        { status: 400 }
      );
    }

    const network = getNetwork(
      req.nextUrl.searchParams.get("network")
    );

    const result = await solanaRpc<{
      value: null | {
        executable: boolean;
        owner: string;
        lamports: number;
      };
    }>(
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
      exists: result.value !== null,
      executable: result.value?.executable ?? false,
      owner: result.value?.owner ?? null,
      lamports: result.value?.lamports ?? null,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Program lookup failed" },
      { status: 502 }
    );
  }
}