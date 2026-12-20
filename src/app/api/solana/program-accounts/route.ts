import { NextRequest, NextResponse } from "next/server";
import { withSolana } from "@/server/http";
import { assertNetworkAllowed, CLUSTERS, effectiveDefaultCluster, type Cluster } from "@/server/helius";
import { isAddress, lookupProgramAccounts } from "@/server/solana-inspect";

export const dynamic = "force-dynamic";

const MAX_LIMIT = 50;

export const GET = (req: NextRequest) =>
  withSolana(req, { anonymous: "allow", feature: "solana_inspect" }, async () => {
    const q = req.nextUrl.searchParams;
    const c = q.get("cluster") ?? (await effectiveDefaultCluster());
    if (!CLUSTERS.includes(c as Cluster)) return NextResponse.json({ error: "cluster must be devnet, testnet or mainnet." }, { status: 400 });
    const cluster = c as Cluster;
    await assertNetworkAllowed(cluster);
    const programId = q.get("programId");
    if (!isAddress(programId)) return NextResponse.json({ error: "That isn't a valid program address." }, { status: 400 });
    const disc = (q.get("disc") ?? "").toLowerCase();
    if (!/^[0-9a-f]{16}$/.test(disc)) return NextResponse.json({ error: "disc must be the account's 8-byte discriminator as 16 hex characters." }, { status: 400 });
    const limit = Math.min(MAX_LIMIT, Math.max(1, Number(q.get("limit") ?? 25) || 25));
    return NextResponse.json(await lookupProgramAccounts(cluster, programId, disc, limit));
  });
