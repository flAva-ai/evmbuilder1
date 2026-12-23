import { NextRequest, NextResponse } from "next/server";
import { withMetered } from "@/server/http";
import { runSolc } from "@/lib/solc-server";

export const runtime = "nodejs";

interface CompileRequest {
  code: string;
  contractName: string;
  /** Also return sizes and solc's static gas estimates (used by the Tools tab). */
  detail?: boolean;
}

const DETAIL_SELECTION = ["abi", "evm.bytecode.object", "evm.deployedBytecode.object", "evm.gasEstimates", "evm.methodIdentifiers"];
const sizeOf = (hex?: string) => Math.floor((hex?.length ?? 0) / 2);

export const POST = (req: NextRequest) =>
  withMetered(req, "compile", async () => {
  try {
    const body = (await req.json()) as CompileRequest;

    if (!body?.code || !body?.contractName) {
      return NextResponse.json(
        { error: "Missing required fields: code, contractName" },
        { status: 400 }
      );
    }

    const { errors, warnings, contracts } = body.detail ? runSolc(body.code, DETAIL_SELECTION) : runSolc(body.code);

    if (errors.length > 0) {
      return NextResponse.json(
        {
          error: "Compilation failed",
          details: errors.map((e) => e.formattedMessage),
        },
        { status: 400 }
      );
    }

    const contract = contracts[body.contractName];

    if (!contract) {
      const available = Object.keys(contracts);
      return NextResponse.json(
        {
          error: `Contract "${body.contractName}" not found in compiled output.${
            available.length ? ` Found: ${available.join(", ")}` : ""
          }`,
        },
        { status: 400 }
      );
    }

    const bytecode = contract.evm?.bytecode?.object ?? "";
    if (!bytecode) {
      return NextResponse.json(
        {
          error: `"${body.contractName}" has no deployable bytecode — it is abstract, an interface or a library. Pick a concrete contract to deploy.`,
        },
        { status: 400 }
      );
    }

    const base = { abi: contract.abi, bytecode: `0x${bytecode}`, warnings: warnings.map((w) => w.formattedMessage) };
    if (!body.detail) return NextResponse.json(base);

    return NextResponse.json({
      ...base,
      detail: {
        // Contract sizes: what must stay under the 24,576-byte deployed limit (EIP-170) and the 49,152-byte init-code limit (EIP-3860).
        sizes: Object.entries(contracts)
          .filter(([, c]) => c.evm?.bytecode?.object)
          .map(([name, c]) => ({ name, deployed: sizeOf(c.evm?.deployedBytecode?.object), init: sizeOf(c.evm?.bytecode?.object) })),
        gas: {
          creation: contract.evm?.gasEstimates?.creation ?? null,
          external: contract.evm?.gasEstimates?.external ?? {},
        },
        methodIds: contract.evm?.methodIdentifiers ?? {},
        optimizer: { enabled: true, runs: 200, evmVersion: "cancun" },
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
});
