import { encodeFunctionData, getAddress, parseAbi, type Hex, type PublicClient } from "viem";

/** Safe's EIP-3770 short names for the chains Flava ships with (anything else needs the name typed in). */
export const SAFE_PREFIX: Record<number, string> = {
  1: "eth",
  11155111: "sep",
  10: "oeth",
  11155420: "opsep",
  137: "matic",
  80002: "amoy",
  8453: "base",
  84532: "basesep",
  42161: "arb1",
  421614: "arb-sepolia",
  43114: "avax",
  43113: "fuji",
  56: "bnb",
  59144: "linea",
  534352: "scr",
  97: "bnbt",
};

export const SAFE_ABI = parseAbi([
  "function getOwners() view returns (address[])",
  "function getThreshold() view returns (uint256)",
  "function VERSION() view returns (string)",
]);

export const OWNABLE_ABI = parseAbi([
  "function owner() view returns (address)",
  "function pendingOwner() view returns (address)",
  "function transferOwnership(address newOwner)",
  "function acceptOwnership()",
]);

export interface SafeTx {
  to: string;
  value: string;
  data: Hex;
}

export type SafeAction = "transferOwnership" | "acceptOwnership";

export function ownershipTx(action: SafeAction, contract: string, newOwner?: string): SafeTx {
  const to = getAddress(contract);
  const data = action === "transferOwnership" ? encodeFunctionData({ abi: OWNABLE_ABI, functionName: "transferOwnership", args: [getAddress(newOwner ?? "")] }) : encodeFunctionData({ abi: OWNABLE_ABI, functionName: "acceptOwnership" });
  return { to, value: "0", data };
}

/** A file the Safe app's Transaction Builder can import ("Drag and drop a JSON file"). */
export function safeBatchJson(chainId: number, name: string, txs: SafeTx[], description = "Prepared with Flava") {
  return {
    version: "1.0",
    chainId: String(chainId),
    createdAt: Date.now(),
    meta: { name, description, txBuilderVersion: "1.17.0" },
    transactions: txs.map((t) => ({ to: t.to, value: t.value, data: t.data, contractMethod: null, contractInputsValues: null })),
  };
}

export function safeLinks(chainId: number, safe: string, prefixOverride?: string) {
  const prefix = (prefixOverride || SAFE_PREFIX[chainId] || "").trim();
  if (!prefix) return null;
  const ref = `${prefix}:${getAddress(safe)}`;
  return {
    home: `https://app.safe.global/home?safe=${ref}`,
    builder: `https://app.safe.global/apps/open?safe=${ref}&appUrl=${encodeURIComponent("https://apps-portal.safe.global/tx-builder")}`,
  };
}

export interface SafeInfo {
  isSafe: boolean;
  owners: string[];
  threshold: number;
  version?: string;
  note?: string;
}

/** Confirms the address is a Safe on this chain, and who can sign for it. */
export async function readSafe(pc: Pick<PublicClient, "getCode" | "readContract">, address: string): Promise<SafeInfo> {
  const a = getAddress(address);
  const code = await pc.getCode({ address: a });
  if (!code || code === "0x") return { isSafe: false, owners: [], threshold: 0, note: "There is no contract at that address on this network. A Safe has a different address on each chain unless it was created with the same settings on each, so deploy or import it here first." };
  try {
    const [owners, threshold] = await Promise.all([
      pc.readContract({ address: a, abi: SAFE_ABI, functionName: "getOwners" }) as Promise<readonly string[]>,
      pc.readContract({ address: a, abi: SAFE_ABI, functionName: "getThreshold" }) as Promise<bigint>,
    ]);
    let version: string | undefined;
    try {
      version = (await pc.readContract({ address: a, abi: SAFE_ABI, functionName: "VERSION" })) as string;
    } catch {
      /* optional */
    }
    return { isSafe: true, owners: [...owners], threshold: Number(threshold), version };
  } catch {
    return { isSafe: false, owners: [], threshold: 0, note: "There is a contract at that address, but it doesn't answer like a Safe (no getOwners/getThreshold). Sending ownership to the wrong kind of contract can lock it forever." };
  }
}
