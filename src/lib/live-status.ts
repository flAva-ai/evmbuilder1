import { createPublicClient, formatEther, formatUnits, getAddress, http, parseAbi, type Hex } from "viem";
import { BUILTIN_NETWORKS } from "@/lib/wallet-store";
import type { DeploymentRecord } from "@/lib/deployments";
import { readProgramStatus } from "@/lib/solana/authority";
import { proxyConnection } from "@/lib/solana/deploy";
import { PublicKey } from "@solana/web3.js";

export interface LiveStatus {
  state: "live" | "missing" | "unreachable";
  note?: string;
  /** Native balance, already formatted. */
  balance?: string;
  symbol?: string;
  owner?: string;
  token?: { name: string; symbol: string; supply: string };
  proxyOf?: string;
  /** Solana: who can upgrade the program (null when immutable). */
  authority?: string | null;
  sizeBytes?: number;
  lastDeploySlot?: number;
}

const TOKEN_ABI = parseAbi(["function name() view returns (string)", "function symbol() view returns (string)", "function decimals() view returns (uint8)", "function totalSupply() view returns (uint256)"]);
const OWNER_ABI = parseAbi(["function owner() view returns (address)"]);
const IMPL_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc735a92a6e4ce67c8d9f7e3" as Hex;

export function evmClientFor(d: DeploymentRecord) {
  if (d.network === "custom") {
    if (!d.rpcUrl || !d.chainId) return null;
    return createPublicClient({ chain: { id: d.chainId, name: d.networkLabel, nativeCurrency: { name: "Native", symbol: "native", decimals: 18 }, rpcUrls: { default: { http: [d.rpcUrl] } } }, transport: http(d.rpcUrl) });
  }
  const n = BUILTIN_NETWORKS[d.network];
  return n ? createPublicClient({ chain: n.chain, transport: http() }) : null;
}

const has = (abi: unknown[] | undefined, name: string) => !!abi?.some((e) => (e as { type?: string; name?: string }).type === "function" && (e as { name?: string }).name === name);

/** Reads a deployment's state straight from its network. Never throws. */
export async function readLive(d: DeploymentRecord): Promise<LiveStatus> {
  try {
    if (d.family === "solana") {
      const res = await readProgramStatus(proxyConnection(d.network === "testnet" ? "testnet" : "devnet"), new PublicKey(d.address));
      if (!res.ok) return { state: "missing", note: res.reason };
      return { state: "live", authority: res.status.authority, sizeBytes: res.status.size, lastDeploySlot: res.status.lastDeploySlot };
    }
    const pc = evmClientFor(d);
    if (!pc) return { state: "unreachable", note: "This network isn't set up in this browser, so it can't be read here." };
    const address = getAddress(d.address);
    const [code, balance] = await Promise.all([pc.getCode({ address }), pc.getBalance({ address })]);
    const symbol = pc.chain?.nativeCurrency.symbol ?? "";
    if (!code || code === "0x") return { state: "missing", note: "No contract at this address on this network (it may have been destroyed, or the network was reset).", balance: formatEther(balance), symbol };
    const out: LiveStatus = { state: "live", balance: formatEther(balance), symbol };
    const abi = d.abi;
    const tasks: Promise<void>[] = [];
    if (!abi || has(abi, "owner")) tasks.push(pc.readContract({ address, abi: OWNER_ABI, functionName: "owner" }).then((o) => void (out.owner = o)).catch(() => undefined));
    if (!abi || (has(abi, "totalSupply") && has(abi, "symbol"))) {
      tasks.push(
        Promise.all([pc.readContract({ address, abi: TOKEN_ABI, functionName: "name" }), pc.readContract({ address, abi: TOKEN_ABI, functionName: "symbol" }), pc.readContract({ address, abi: TOKEN_ABI, functionName: "decimals" }), pc.readContract({ address, abi: TOKEN_ABI, functionName: "totalSupply" })])
          .then(([name, sym, dec, sup]) => void (out.token = { name, symbol: sym, supply: formatUnits(sup, dec) }))
          .catch(() => undefined),
      );
    }
    tasks.push(
      pc.getStorageAt({ address, slot: IMPL_SLOT }).then((v) => {
        if (v && /[1-9a-f]/i.test(v.slice(2))) out.proxyOf = getAddress("0x" + v.slice(-40));
      }).catch(() => undefined),
    );
    await Promise.all(tasks);
    return out;
  } catch (e) {
    return { state: "unreachable", note: e instanceof Error ? (e as { shortMessage?: string }).shortMessage ?? e.message.split("\n")[0] : "Couldn't reach the network." };
  }
}
