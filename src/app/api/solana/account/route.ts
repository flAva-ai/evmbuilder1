import { NextRequest, NextResponse } from "next/server";
import { withSolana } from "@/server/http";
import { assertNetworkAllowed, CLUSTERS, effectiveDefaultCluster, type Cluster } from "@/server/helius";
import { isAddress, lookupAccount } from "@/server/solana-inspect";

export const dynamic = "force-dynamic";

export const GET = (req: NextRequest) =>
  withSolana(req, { anonymous: "allow", feature: "solana_inspect" }, async () => {
    const c = req.nextUrl.searchParams.get("cluster") ?? (await effectiveDefaultCluster());
    if (!CLUSTERS.includes(c as Cluster)) return NextResponse.json({ error: "cluster must be devnet, testnet or mainnet." }, { status: 400 });
    const cluster = c as Cluster;
    await assertNetworkAllowed(cluster);
    const address = req.nextUrl.searchParams.get("address");
    if (!isAddress(address)) return NextResponse.json({ error: "That isn't a valid Solana address." }, { status: 400 });
    return NextResponse.json(await lookupAccount(cluster, address));
  });
