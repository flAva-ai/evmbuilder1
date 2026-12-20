import { NextRequest, NextResponse } from "next/server";
import { readJson, withSolana } from "@/server/http";
import { assertNetworkAllowed, CLUSTERS, rpc, type Cluster } from "@/server/helius";

export const dynamic = "force-dynamic";

/**
 * A narrow JSON-RPC pass-through so the browser can talk to Solana without ever holding the Helius key.
 * Only the methods a wallet-side deploy needs are allowed; this is not an open proxy.
 */
const ALLOWED = new Set([
  "getLatestBlockhash",
  "getBalance",
  "getAccountInfo",
  "getMinimumBalanceForRentExemption",
  "getRecentPrioritizationFees",
  "getPriorityFeeEstimate",
  "getSignatureStatuses",
  "simulateTransaction",
  "sendTransaction",
  "getFeeForMessage",
  "isBlockhashValid",
  "getBlockHeight",
  "requestAirdrop", // devnet and testnet only
]);

/** A 300 KB program is ~330 write transactions plus status polling, so this is far above the 60/min default. */
const DEPLOY_LIMITS = { account: 3000, ip: 1200 };

export const POST = (req: NextRequest) =>
  withSolana(req, { anonymous: "allow", limits: DEPLOY_LIMITS }, async (ctx) => {
    const body = (await readJson(req)) as { cluster?: string; method?: string; params?: unknown } | null;
    if (!body || typeof body.method !== "string" || !ALLOWED.has(body.method)) {
      return NextResponse.json({ error: "That RPC method isn't available here." }, { status: 400 });
    }
    if (!CLUSTERS.includes(body.cluster as Cluster)) return NextResponse.json({ error: "cluster must be devnet, testnet or mainnet." }, { status: 400 });
    if (body.params !== undefined && !Array.isArray(body.params)) return NextResponse.json({ error: "params must be an array." }, { status: 400 });
    const cluster = body.cluster as Cluster;
    // Without accounts anyone can use devnet/testnet; real-funds mainnet always needs a signed-in account.
    if (cluster === "mainnet" && !ctx.owner) return NextResponse.json({ error: "Mainnet needs a signed-in account." }, { status: 403 });
    if (body.method === "requestAirdrop" && cluster === "mainnet") return NextResponse.json({ error: "Airdrops only exist on devnet and testnet." }, { status: 400 });
    await assertNetworkAllowed(cluster);
    const { result } = await rpc(cluster, body.method, (body.params as unknown[]) ?? [], 30_000);
    // Sending a transaction is what a deploy costs us, so it's logged per account (reads aren't).
    if (body.method === "sendTransaction") await ctx.log("solana_tx");
    return NextResponse.json({ result });
  });
