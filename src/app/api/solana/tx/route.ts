import { NextRequest, NextResponse } from "next/server";
import { withSolana } from "@/server/http";
import { assertNetworkAllowed, CLUSTERS, effectiveDefaultCluster, type Cluster } from "@/server/helius";
import { isSignature, lookupTransaction } from "@/server/solana-inspect";

export const dynamic = "force-dynamic";

export const GET = (req: NextRequest) =>
  withSolana(req, { anonymous: "allow", feature: "solana_decode" }, async () => {
    const c = req.nextUrl.searchParams.get("cluster") ?? (await effectiveDefaultCluster());
    if (!CLUSTERS.includes(c as Cluster)) return NextResponse.json({ error: "cluster must be devnet, testnet or mainnet." }, { status: 400 });
    const cluster = c as Cluster;
    await assertNetworkAllowed(cluster);
    const signature = (req.nextUrl.searchParams.get("signature") ?? "").trim();
    if (!isSignature(signature)) return NextResponse.json({ error: "That isn't a valid transaction signature (a long base58 string, 87 or 88 characters)." }, { status: 400 });
    return NextResponse.json(await lookupTransaction(cluster, signature));
  });
