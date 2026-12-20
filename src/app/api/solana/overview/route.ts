import { NextRequest, NextResponse } from "next/server";
import { withSolana } from "@/server/http";
import { assertNetworkAllowed, assetCount, CLUSTERS, effectiveDefaultCluster, endpointFor, getBalance, priorityFees, type Cluster } from "@/server/helius";
import { base58Decode } from "@/server/base58";

export const dynamic = "force-dynamic";

// A short cache keeps repeated refreshes from spending credits (balance 1 + fees 1 + assets 10 per load).
const cache = new Map<string, { at: number; body: unknown }>();
const TTL_MS = 10_000;

function validAddress(a: string | null): a is string {
  if (!a || a.length < 32 || a.length > 44) return false;
  return base58Decode(a)?.length === 32;
}

export const GET = (req: NextRequest) =>
  withSolana(req, { anonymous: "allow", feature: "solana_overview" }, async (ctx) => {
    const c = req.nextUrl.searchParams.get("cluster") ?? (await effectiveDefaultCluster());
    if (!CLUSTERS.includes(c as Cluster)) return NextResponse.json({ error: "cluster must be devnet, testnet or mainnet." }, { status: 400 });
    const cluster = c as Cluster;
    await assertNetworkAllowed(cluster);

    // Signed in: always the account's own address. Anonymous: the address being looked up (public chain data).
    const address = ctx.address ?? req.nextUrl.searchParams.get("address");
    if (!validAddress(address)) return NextResponse.json({ error: "That isn't a valid Solana address." }, { status: 400 });

    const key = `${address}:${cluster}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return NextResponse.json(hit.body);

    const [balanceLamports, fees, assets] = await Promise.all([getBalance(cluster, address), priorityFees(cluster), assetCount(cluster, address)]);
    const body = { cluster, provider: endpointFor(cluster).provider, address, balanceLamports, priorityFees: fees, assets, fetchedAt: Date.now() };
    if (cache.size > 500) cache.clear();
    cache.set(key, { at: Date.now(), body });
    return NextResponse.json(body);
  });
