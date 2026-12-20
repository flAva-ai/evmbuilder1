import { NextRequest, NextResponse } from "next/server";
import { withMetered } from "@/server/http";
import { runSolc } from "@/lib/solc-server";

export const runtime = "nodejs";

interface CompileRequest {
  code: string;
  contractName: string;
}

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

    const { errors, warnings, contracts } = runSolc(body.code);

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

    return NextResponse.json({
      abi: contract.abi,
      bytecode: `0x${bytecode}`,
      warnings: warnings.map((w) => w.formattedMessage),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
});
