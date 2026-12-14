import { NextRequest, NextResponse } from "next/server";
import {
  solanaRpc,
  validSignature,
} from "@/lib/solana/rpc";
import { getNetwork } from "@/lib/solana/config";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ signature: string }> }
) {
  try {
    const { signature } = await context.params;

    if (!validSignature(signature)) {
      return NextResponse.json(
        { error: "Invalid transaction signature" },
        { status: 400 }
      );
    }

    const network = getNetwork(
      req.nextUrl.searchParams.get("network")
    );

    const result = await solanaRpc<{
      value: Array<{
        slot: number;
        confirmations: number | null;
        confirmationStatus: string | null;
        err: unknown;
      } | null>;
    }>(
      "getSignatureStatuses",
      [[signature], { searchTransactionHistory: true }],
      network
    );

    const status = result.value[0];

    return NextResponse.json({
      success: true,
      network,
      signature,
      found: status !== null,
      confirmed: status?.confirmationStatus === "confirmed" ||
        status?.confirmationStatus === "finalized",
      status,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Transaction lookup failed" },
      { status: 502 }
    );
  }
}