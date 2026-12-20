/**
 * Server-side Solana access through Helius. The API key lives only in this process: the browser never
 * sees it, and no error message produced here contains it.
 *
 *   SOLANA_DEFAULT_NETWORK      devnet (default) | testnet | mainnet
 *   SOLANA_DEVNET_RPC_URL       RPC endpoints per network (default: Solana's public RPC)
 *   SOLANA_TESTNET_RPC_URL
 *   SOLANA_MAINNET_RPC_URL
 *   HELIUS_API_KEY              serves devnet and mainnet through Helius (priority fee API, asset lookups,
 *                               higher limits); testnet always uses SOLANA_TESTNET_RPC_URL
 *   HELIUS_RPC_URL_<NETWORK>    optional explicit override (dedicated node, tests)
 *
 * Solana's public RPC is heavily rate limited and meant for development only. Responses say which
 * provider answered.
 */
export type Cluster = "devnet" | "testnet" | "mainnet";
export const CLUSTERS: readonly Cluster[] = ["devnet", "testnet", "mainnet"];

const PUBLIC_RPC: Record<Cluster, string> = {
  devnet: "https://api.devnet.solana.com",
  testnet: "https://api.testnet.solana.com",
  mainnet: "https://api.mainnet-beta.solana.com",
};

/** SOLANA_DEFAULT_NETWORK, falling back to devnet when unset or not recognised. */
export function defaultCluster(): Cluster {
  const v = (process.env.SOLANA_DEFAULT_NETWORK ?? "").trim().toLowerCase();
  if (v === "mainnet-beta") return "mainnet";
  return CLUSTERS.includes(v as Cluster) ? (v as Cluster) : "devnet";
}

const isHeliusUrl = (url: string) => {
  try {
    return new URL(url).hostname.endsWith("helius-rpc.com");
  } catch {
    return false;
  }
};

export class SolanaRpcError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface Endpoint {
  url: string;
  provider: "helius" | "public";
}

/**
 * Which endpoint serves a network, highest priority first:
 *   1. HELIUS_RPC_URL_<NETWORK>   (explicit Helius/dedicated override, also used by tests)
 *   2. HELIUS_API_KEY             (devnet and mainnet; Helius has no testnet)
 *   3. SOLANA_<NETWORK>_RPC_URL   (any provider; defaults to Solana's public RPC)
 * A URL on helius-rpc.com counts as Helius wherever it came from, so the Helius-only features
 * (priority fee estimates, asset lookups) switch on with it.
 */
export function endpointFor(cluster: Cluster): Endpoint {
  const override = process.env[`HELIUS_RPC_URL_${cluster.toUpperCase()}`];
  if (override) return { url: override, provider: "helius" };
  const key = process.env.HELIUS_API_KEY;
  if (key && cluster !== "testnet") return { url: `https://${cluster}.helius-rpc.com/?api-key=${encodeURIComponent(key)}`, provider: "helius" };
  const configured = process.env[`SOLANA_${cluster.toUpperCase()}_RPC_URL`]?.trim();
  const url = configured || PUBLIC_RPC[cluster];
  return { url, provider: isHeliusUrl(url) ? "helius" : "public" };
}

/** Removes anything key-like from text before it can reach a log line or a response. */
function scrub(text: string): string {
  return text.replace(/api-key=[^&\s"')]+/gi, "api-key=***").replace(/https?:\/\/[^\s"']*helius[^\s"']*/gi, "[rpc]");
}

interface RpcOk<T> {
  result: T;
}
interface RpcFail {
  error: { code: number; message: string };
}

export async function rpc<T>(cluster: Cluster, method: string, params: unknown[] = [], timeoutMs = 8000): Promise<{ result: T; provider: Endpoint["provider"] }> {
  const ep = endpointFor(cluster);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(ep.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: ctl.signal,
      cache: "no-store",
    });
    if (res.status === 429) throw new SolanaRpcError(503, "The Solana RPC is rate limiting us. Try again in a moment.");
    if (res.status === 401 || res.status === 403) throw new SolanaRpcError(502, "The Solana RPC rejected our credentials. Check HELIUS_API_KEY on the server.");
    const json = (await res.json().catch(() => null)) as (RpcOk<T> & Partial<RpcFail>) | RpcFail | null;
    if (!json) throw new SolanaRpcError(502, `The Solana RPC answered ${res.status} without JSON.`);
    if ("error" in json && json.error) throw new SolanaRpcError(502, `Solana RPC error: ${scrub(String(json.error.message)).slice(0, 200)}`);
    if (!res.ok) throw new SolanaRpcError(502, `The Solana RPC answered ${res.status}.`);
    return { result: (json as RpcOk<T>).result, provider: ep.provider };
  } catch (e) {
    if (e instanceof SolanaRpcError) throw e;
    if (e instanceof Error && e.name === "AbortError") throw new SolanaRpcError(504, "The Solana RPC took too long to answer.");
    throw new SolanaRpcError(502, "Couldn't reach the Solana RPC.");
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------------------- typed helpers ---------------------------- */

export async function getBalance(cluster: Cluster, address: string) {
  const { result } = await rpc<{ value: number }>(cluster, "getBalance", [address, { commitment: "confirmed" }]);
  return result.value;
}

export async function minimumRent(cluster: Cluster, sizeBytes: number) {
  const { result } = await rpc<number>(cluster, "getMinimumBalanceForRentExemption", [sizeBytes]);
  return result;
}

export interface PriorityFees {
  /** micro-lamports per compute unit */
  levels: { min: number; low: number; medium: number; high: number; veryHigh: number };
  source: "helius" | "recent-fees";
}

/** Helius' estimator when available; otherwise percentiles of recent prioritization fees. */
export async function priorityFees(cluster: Cluster): Promise<PriorityFees> {
  if (endpointFor(cluster).provider === "helius") {
    try {
      const { result } = await rpc<{ priorityFeeLevels?: Record<string, number> }>(cluster, "getPriorityFeeEstimate", [
        { options: { includeAllPriorityFeeLevels: true } },
      ]);
      const l = result.priorityFeeLevels;
      if (l && typeof l.medium === "number") {
        return {
          source: "helius",
          levels: { min: l.min ?? 0, low: l.low ?? 0, medium: l.medium, high: l.high ?? l.medium, veryHigh: l.veryHigh ?? l.high ?? l.medium },
        };
      }
    } catch (e) {
      if (e instanceof SolanaRpcError && e.status !== 502) throw e;
      // fall through to the generic method
    }
  }
  const { result } = await rpc<{ prioritizationFee: number }[]>(cluster, "getRecentPrioritizationFees", [[]]);
  const fees = result.map((r) => r.prioritizationFee).sort((a, b) => a - b);
  const at = (p: number) => (fees.length ? fees[Math.min(fees.length - 1, Math.floor(p * fees.length))] : 0);
  return { source: "recent-fees", levels: { min: 0, low: at(0.25), medium: at(0.5), high: at(0.75), veryHigh: at(0.95) } };
}

/** Number of tokens and NFTs the wallet holds, via Helius DAS. Null when the provider has no DAS. */
export async function assetCount(cluster: Cluster, address: string): Promise<number | null> {
  if (endpointFor(cluster).provider !== "helius") return null;
  try {
    const { result } = await rpc<{ total?: number }>(cluster, "getAssetsByOwner", [
      { ownerAddress: address, page: 1, limit: 1, displayOptions: { showFungible: true } },
    ]);
    return typeof result.total === "number" ? result.total : null;
  } catch {
    return null; // a nice-to-have: never fail the whole overview for it
  }
}

/* ------------------------- mainnet availability ------------------------- */

export interface MainnetStatus {
  enabled: boolean;
  /** Why mainnet is off, in words fit for the UI. */
  reason?: string;
}

let mainnetCache: { at: number; status: MainnetStatus } | null = null;

/**
 * Mainnet is only offered while Helius is configured AND answering. Devnet and testnet stay available
 * either way. The health probe costs one credit and is cached (60 s when healthy, 15 s when not).
 */
export async function mainnetStatus(now = Date.now()): Promise<MainnetStatus> {
  const ttl = mainnetCache?.status.enabled ? 60_000 : 15_000;
  if (mainnetCache && now - mainnetCache.at < ttl) return mainnetCache.status;

  let status: MainnetStatus;
  if (endpointFor("mainnet").provider !== "helius") {
    status = { enabled: false, reason: "Mainnet needs Helius, which isn't set up on this server. Devnet and testnet are available." };
  } else {
    try {
      const { result } = await rpc<string>("mainnet", "getHealth", [], 4000);
      status = result === "ok" ? { enabled: true } : { enabled: false, reason: "Helius says mainnet isn't healthy right now. Devnet and testnet are available." };
    } catch {
      status = { enabled: false, reason: "Helius isn't responding right now, so mainnet is off. Devnet and testnet are available." };
    }
  }
  mainnetCache = { at: now, status };
  return status;
}

/** Test hook: forget the cached health result. */
export function resetMainnetStatus() {
  mainnetCache = null;
}

/** Throws a 403 when the network is mainnet and Helius isn't working. */
export async function assertNetworkAllowed(cluster: Cluster) {
  if (cluster !== "mainnet") return;
  const st = await mainnetStatus();
  if (!st.enabled) throw new SolanaRpcError(403, st.reason ?? "Mainnet is unavailable.");
}

/** The network to open on: SOLANA_DEFAULT_NETWORK, unless that is mainnet and mainnet is off. */
export async function effectiveDefaultCluster(): Promise<Cluster> {
  const d = defaultCluster();
  return d === "mainnet" && !(await mainnetStatus()).enabled ? "devnet" : d;
}
