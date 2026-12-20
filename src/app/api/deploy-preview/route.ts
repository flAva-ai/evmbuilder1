import { NextRequest, NextResponse } from "next/server";
import { withMetered } from "@/server/http";
import { buildDeployScript } from "@/lib/deploy-script";
import type { DeployPreviewRequest, DeployPreviewResponse } from "@/types/flow";

export const POST = (req: NextRequest) =>
  withMetered(req, "deploy_preview", async () => {
  try {
    const body = (await req.json()) as DeployPreviewRequest;

    if (!body?.code || !body?.contractName) {
      return NextResponse.json(
        { error: "Missing required fields: code, contractName" },
        { status: 400 }
      );
    }

    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(body.contractName)) {
      return NextResponse.json({ error: "Invalid contract name." }, { status: 400 });
    }

    let built: ReturnType<typeof buildDeployScript>;
    try {
      built = buildDeployScript({
        contractName: body.contractName,
        network: body.network,
        customNetwork: body.customNetwork,
        constructorArgs: body.constructorArgs,
      });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Invalid network." }, { status: 400 });
    }
    const { deployScript, notes, network } = built;

    const abiPreview = `// Illustrative only — run \`npx hardhat compile\` to generate the real ABI/bytecode.
// artifacts/contracts/${body.contractName}.sol/${body.contractName}.json will contain:
{
  "contractName": "${body.contractName}",
  "abi": [ /* generated from your Solidity source at compile time */ ],
  "bytecode": "0x..."
}`;

    const response: DeployPreviewResponse = {
      deployScript,
      abiPreview,
      notes: [
        `Preview mode: no transaction is broadcast. Nothing touches ${network.name}.`,
        "Compile the contract locally (Hardhat/Foundry) to get the real ABI and bytecode before deploying.",
        ...notes,
      ],
    };

    return NextResponse.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
});
