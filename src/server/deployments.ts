import { isAddress } from "viem";
import { CHAIN_BY_KEY } from "@/lib/chains";
import { base58Decode } from "./base58";
import type { DeploymentDoc } from "./flow-db";
import { assertPublicHttps } from "./explorer-verify";
import { HttpError } from "./flows-service";

const MAX_ABI_BYTES = 200_000;
const SOLANA_NETWORKS = ["devnet", "testnet", "mainnet"];
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export type DeploymentInput = Omit<DeploymentDoc, "_id" | "owner" | "createdAt">;

/** Checks what the browser sent. The deployment itself isn't verified on chain: it is the person's own list. */
export async function parseDeploymentInput(raw: unknown): Promise<DeploymentInput> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const family = b.family === "solana" ? "solana" : b.family === "evm" ? "evm" : null;
  if (!family) throw new HttpError(400, "Pick EVM or Solana.");
  const network = str(b.network, 40);
  const name = str(b.name, 64) || (family === "evm" ? "Contract" : "Program");
  const address = str(b.address, 64);
  const out: DeploymentInput = { family, network, networkLabel: str(b.networkLabel, 60) || network, address, name };
  if (family === "evm") {
    if (!isAddress(address)) throw new HttpError(400, "That isn't a contract address.");
    out.address = address.toLowerCase();
    if (network === "custom") {
      const rpcUrl = str(b.rpcUrl, 300);
      const chainId = Number(b.chainId);
      if (!rpcUrl) throw new HttpError(400, "A custom network needs its RPC address.");
      if (!Number.isInteger(chainId) || chainId <= 0) throw new HttpError(400, "A custom network needs its chain id.");
      await assertPublicHttps(rpcUrl, "RPC address");
      out.rpcUrl = rpcUrl;
      out.chainId = chainId;
    } else if (!CHAIN_BY_KEY[network]) throw new HttpError(400, "Pick a network.");
    else if (CHAIN_BY_KEY[network].disabled) throw new HttpError(400, "That network is switched off right now.");
    else out.chainId = CHAIN_BY_KEY[network].chain.id;
    const abi = b.abi;
    if (abi !== undefined && abi !== null) {
      if (!Array.isArray(abi) || JSON.stringify(abi).length > MAX_ABI_BYTES) throw new HttpError(400, "The ABI is missing or too large.");
      out.abi = abi;
    }
  } else {
    if (!SOLANA_NETWORKS.includes(network)) throw new HttpError(400, "Pick devnet, testnet or mainnet.");
    const d = base58Decode(address);
    if (!d || d.length !== 32) throw new HttpError(400, "That isn't a valid program id.");
  }
  const tx = str(b.txHash, 100);
  if (tx) {
    if (!/^(0x[0-9a-fA-F]{64}|[1-9A-HJ-NP-Za-km-z]{60,100})$/.test(tx)) throw new HttpError(400, "That transaction id doesn't look right.");
    out.txHash = tx;
  }
  const label = str(b.label, 60);
  if (label) out.label = label;
  return out;
}
