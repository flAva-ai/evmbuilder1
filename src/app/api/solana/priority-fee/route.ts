import { NextRequest, NextResponse } from "next/server";
import { withSolana } from "@/server/http";
import { assertNetworkAllowed, CLUSTERS, effectiveDefaultCluster, priorityFees, type Cluster } from "@/server/helius";

export const dynamic = "force-dynamic";

const cache = new Map<string, { at: number; body: unknown }>();
const TTL_MS = 15_000;

/** Current suggested priority fees (micro-lamports per compute unit) for one network. */
export const GET = (req: NextRequest) =>
  withSolana(req, { anonymous: "allow", feature: "solana_cost" }, async () => {
    const c = req.nextUrl.searchParams.get("cluster") ?? (await effectiveDefaultCluster());
    if (!CLUSTERS.includes(c as Cluster)) return NextResponse.json({ error: "cluster must be devnet, testnet or mainnet." }, { status: 400 });
    const cluster = c as Cluster;
    await assertNetworkAllowed(cluster);
    const hit = cache.get(cluster);
    if (hit && Date.now() - hit.at < TTL_MS) return NextResponse.json(hit.body);
    const fees = await priorityFees(cluster);
    const body = { cluster, ...fees, fetchedAt: Date.now() };
    cache.set(cluster, { at: Date.now(), body });
    return NextResponse.json(body);
  });
