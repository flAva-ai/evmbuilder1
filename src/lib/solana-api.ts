import { guardedFetch } from "@/lib/api-client";
import type { AccountLookup, ProgramAccountsResult } from "@/server/solana-inspect";
import type { RawTx } from "@/lib/solana/tx-decode";
export type { AccountLookup, ProgramAccountsResult };
export type Cluster = "devnet" | "testnet" | "mainnet";

export interface SolanaConfig {
  defaultNetwork: Cluster;
  /** Mainnet is only offered while Helius is configured and answering. */
  mainnet: { enabled: boolean; reason?: string };
  networks: { cluster: Cluster; provider: "helius" | "public" }[];
}

export const fetchSolanaConfig = () => fetch("/api/solana/config", { cache: "no-store" }).then((r) => r.json() as Promise<SolanaConfig>);

export interface SolanaOverview {
  cluster: Cluster;
  provider: "helius" | "public";
  address: string;
  balanceLamports: number;
  priorityFees: { source: "helius" | "recent-fees"; levels: { min: number; low: number; medium: number; high: number; veryHigh: number } };
  assets: number | null;
  fetchedAt: number;
}

export interface DeployCostResponse {
  cluster: Cluster;
  provider: "helius" | "public";
  programBytes: number;
  maxLenBytes: number;
  transactions: number;
  lamports: {
    programAccountRent: number;
    programDataRent: number;
    bufferRent: number;
    fees: number;
    netCost: number;
    peakBalance: number;
  };
}

async function get<T>(url: string): Promise<T> {
  const res = await guardedFetch(url, { cache: "no-store" });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(json?.error ?? `The server answered ${res.status}.`);
  return json as T;
}

/** `address` is only needed without an account; signed-in users are looked up by their session. */
export const fetchOverview = (cluster: Cluster, address?: string) =>
  get<SolanaOverview>(`/api/solana/overview?cluster=${cluster}${address ? `&address=${encodeURIComponent(address)}` : ""}`);

export const fetchDeployCost = (cluster: Cluster, programBytes: number, maxLenBytes?: number) =>
  get<DeployCostResponse>(
    `/api/solana/deploy-cost?cluster=${cluster}&programBytes=${programBytes}${maxLenBytes ? `&maxLenBytes=${maxLenBytes}` : ""}`,
  );

export interface PriorityFeeResponse {
  cluster: Cluster;
  source: "helius" | "recent-fees";
  levels: { min: number; low: number; medium: number; high: number; veryHigh: number };
}
export const fetchPriorityFees = (cluster: Cluster) => get<PriorityFeeResponse>(`/api/solana/priority-fee?cluster=${cluster}`);

export const fetchAccount = (cluster: Cluster, address: string) =>
  get<AccountLookup>(`/api/solana/account?cluster=${cluster}&address=${encodeURIComponent(address.trim())}`);

export const fetchTransaction = (cluster: Cluster, signature: string) =>
  get<{ cluster: Cluster; signature: string; tx: RawTx }>(`/api/solana/tx?cluster=${cluster}&signature=${encodeURIComponent(signature.trim())}`);

export const fetchProgramAccounts = (cluster: Cluster, programId: string, discriminatorHex: string, limit = 25) =>
  get<ProgramAccountsResult>(
    `/api/solana/program-accounts?cluster=${cluster}&programId=${encodeURIComponent(programId.trim())}&disc=${discriminatorHex}&limit=${limit}`,
  );

export const LAMPORTS_PER_SOL = 1_000_000_000;

/** 1.5 SOL, 0.002039 SOL ... trimmed, never scientific notation. */
export function formatSol(lamports: number): string {
  const sol = lamports / LAMPORTS_PER_SOL;
  if (sol === 0) return "0";
  const digits = sol >= 100 ? 2 : sol >= 1 ? 4 : 6;
  return sol.toFixed(digits).replace(/\.?0+$/, "");
}
