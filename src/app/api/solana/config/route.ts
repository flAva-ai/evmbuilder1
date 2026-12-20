import { NextResponse } from "next/server";
import { CLUSTERS, effectiveDefaultCluster, endpointFor, mainnetStatus } from "@/server/helius";

export const dynamic = "force-dynamic";

/** Non-secret settings the Solana page needs before it can load anything. */
export async function GET() {
  const [defaultNetwork, mainnet] = await Promise.all([effectiveDefaultCluster(), mainnetStatus()]);
  return NextResponse.json({
    defaultNetwork,
    // Mainnet is only offered while Helius is configured and answering.
    mainnet,
    networks: CLUSTERS.map((c) => ({ cluster: c, provider: endpointFor(c).provider })),
  });
}
