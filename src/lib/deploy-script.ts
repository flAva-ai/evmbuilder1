import type { CustomDeployNetwork, DeployNetwork } from "@/types/flow";

import { CHAINS, onChainsChanged } from "@/lib/chains";

/** Every built-in chain, keyed by network key (fuji, avalanche-mainnet, ethereum, base, ...). */
type NetworkRow = { name: string; chainId: number; rpcUrl: string; explorer: string; hardhatKey: string; symbol: string };
const networkRows = (): Record<string, NetworkRow> =>
  Object.fromEntries(
    CHAINS.map((c) => [c.key, { name: c.chain.name, chainId: c.chain.id, rpcUrl: c.rpcUrl, explorer: c.explorer, hardhatKey: c.hardhatKey, symbol: c.chain.nativeCurrency.symbol }]),
  );
export const NETWORK_CONFIG: Record<string, NetworkRow> = networkRows();
// Refreshed in place when an admin changes a chain's RPC or explorer.
onChainsChanged(() => Object.assign(NETWORK_CONFIG, networkRows()));

export interface BuildDeployScriptInput {
  contractName: string;
  network: DeployNetwork;
  customNetwork?: CustomDeployNetwork;
  constructorArgs?: string;
}

interface ResolvedNetwork {
  name: string;
  chainId: number;
  rpcUrl: string;
  explorer: string | null;
  hardhatKey: string;
  symbol: string;
}

/** Strips anything that could break out of a JS string or a comment in the generated script. */
function safe(text: string) {
  return text.replace(/[^\p{L}\p{N} ._:/@?&=#%+~,()-]/gu, "").slice(0, 200);
}

export function resolveDeployNetwork(
  key: DeployNetwork,
  custom?: CustomDeployNetwork,
): ResolvedNetwork {
  if (key in NETWORK_CONFIG) return { ...NETWORK_CONFIG[key] };
  if (!custom) throw new Error("Unknown network. Send the L1 details as customNetwork.");
  if (!Number.isSafeInteger(custom.chainId) || custom.chainId < 1) throw new Error("Invalid chain ID.");
  let rpc: URL;
  try {
    rpc = new URL(custom.rpcUrl);
  } catch {
    throw new Error("Invalid RPC URL.");
  }
  if (rpc.protocol !== "https:" && rpc.protocol !== "http:") throw new Error("Invalid RPC URL.");
  // The URL goes into a script the user will run, so never echo credentials back.
  rpc.username = "";
  rpc.password = "";
  return {
    name: safe(custom.name) || `Chain ${custom.chainId}`,
    chainId: custom.chainId,
    rpcUrl: rpc.toString(),
    explorer: custom.explorerUrl ? safe(custom.explorerUrl).replace(/\/$/, "") : null,
    hardhatKey: `l1_${custom.chainId}`,
    symbol: safe(custom.symbol) || "AVAX",
  };
}

export function buildDeployScript({
  contractName,
  network: networkKey,
  customNetwork,
  constructorArgs,
}: BuildDeployScriptInput) {
  const network = resolveDeployNetwork(networkKey ?? "fuji", customNetwork);
  const args = constructorArgs?.trim();

  const deployScript = `import { ethers } from "hardhat";

async function main() {
  const ${contractName}Factory = await ethers.getContractFactory("${contractName}");

  const contract = await ${contractName}Factory.deploy(${args ? `\n    ${args}\n  ` : ""});
  await contract.waitForDeployment();

  const address = await contract.getAddress();
  console.log("${contractName} deployed to:", address);
  console.log("Network: ${network.name} (chainId ${network.chainId})");
${network.explorer ? `  console.log("Explorer:", \`${network.explorer}/address/\${address}\`);\n` : ""}
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
`;

  const isBuiltin = networkKey in NETWORK_CONFIG;
  const notes = [
    `Run with: npx hardhat run scripts/deploy.ts --network ${network.hardhatKey}`,
    "Set PRIVATE_KEY in your .env before running (see .env.example).",
    `RPC: ${network.rpcUrl}`,
    ...(isBuiltin
      ? []
      : [
          `Add this network to hardhat.config.ts under "networks": ${network.hardhatKey}: { url: "${network.rpcUrl}", chainId: ${network.chainId}, accounts: process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [] }`,
          `The deployer account needs ${network.symbol} on ${network.name} to pay gas.`,
        ]),
  ];

  return { deployScript, notes, network };
}
