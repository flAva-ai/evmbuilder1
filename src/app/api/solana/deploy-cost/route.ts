import { NextRequest, NextResponse } from "next/server";
import { withSolana } from "@/server/http";
import { assertNetworkAllowed, CLUSTERS, effectiveDefaultCluster, endpointFor, minimumRent, type Cluster } from "@/server/helius";
import { computeDeployCost, validateSizes } from "@/server/deploy-cost";

export const dynamic = "force-dynamic";

export const GET = (req: NextRequest) =>
  withSolana(req, { anonymous: "allow", feature: "solana_cost" }, async () => {
    const q = req.nextUrl.searchParams;
    const c = q.get("cluster") ?? (await effectiveDefaultCluster());
    if (!CLUSTERS.includes(c as Cluster)) return NextResponse.json({ error: "cluster must be devnet, testnet or mainnet." }, { status: 400 });
    const cluster = c as Cluster;
    await assertNetworkAllowed(cluster);
    const { programBytes, maxLenBytes } = validateSizes(q.get("programBytes"), q.get("maxLenBytes"));

    // Live rent from the network, so the figures follow any change to the rent rate.
    const cost = await computeDeployCost(programBytes, maxLenBytes, (size) => minimumRent(cluster, size));
    return NextResponse.json({ cluster, provider: endpointFor(cluster).provider, ...cost });
  });
