import { NextRequest, NextResponse } from "next/server";
import {
  solanaRpc,
  validAddress,
  validSignature,
} from "@/lib/solana/rpc";
import { getNetwork } from "@/lib/solana/config";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (!validAddress(body.programId)) {
      return NextResponse.json(
        { error: "Invalid program ID" },
        { status: 400 }
      );
    }

    if (!validSignature(body.signature)) {
      return NextResponse.json(
        { error: "Invalid transaction signature" },
        { status: 400 }
      );
    }

    const network = getNetwork(body.network);

    const [account, signatures] = await Promise.all([
      solanaRpc<{
        value: null | {
          executable: boolean;
          owner: string;
          lamports: number;
        };
      }>(
        "getAccountInfo",
        [
          body.programId,
          {
            encoding: "base64",
            commitment: "confirmed",
          },
        ],
        network
      ),

      solanaRpc<{
        value: Array<{
          err: unknown;
          confirmationStatus: string | null;
          slot: number;
        } | null>;
      }>(
        "getSignatureStatuses",
        [[body.signature], { searchTransactionHistory: true }],
        network
      ),
    ]);

    const status = signatures.value[0];
    const executable = account.value?.executable ?? false;
    const transactionSucceeded = Boolean(
      status &&
      !status.err &&
      (
        status.confirmationStatus === "confirmed" ||
        status.confirmationStatus === "finalized"
      )
    );

    return NextResponse.json({
      success: true,
      network,
      programId: body.programId,
      signature: body.signature,
      programExists: account.value !== null,
      executable,
      transactionSucceeded,
      verified: executable && transactionSucceeded,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Verification failed" },
      { status: 502 }
    );
  }
}