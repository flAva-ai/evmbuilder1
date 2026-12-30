import { NextRequest, NextResponse } from "next/server";
import { readJson, withAdmin } from "@/server/http";
import { FEATURES } from "@/server/plans";
import { loadSettings, resolve, saveSettings } from "@/server/settings";
import { CHAINS, chainDefaults } from "@/lib/chains";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function view(db: Parameters<Parameters<typeof withAdmin>[1]>[0]) {
  const s = await loadSettings(db);
  return {
    features: Object.fromEntries(Object.entries(FEATURES).map(([k, label]) => [k, label])),
    defaults: (({ limits, monitors, deployments }) => ({ limits, monitors, deployments }))(resolve(null)),
    limits: s.limits,
    monitors: s.monitors,
    deployments: s.deployments,
    site: s.site,
<<<<<<< HEAD
<<<<<<< HEAD
    ads: s.ads,
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
    chains: CHAINS.map((c) => ({ key: c.key, label: c.label, mainnet: c.mainnet, enabled: !c.disabled, rpcUrl: c.rpcUrl, explorer: c.explorer, defaultRpcUrl: chainDefaults(c.key)?.rpcUrl, defaultExplorer: chainDefaults(c.key)?.explorer, override: s.chains[c.key] ?? null })),
    updatedAt: s.raw?.updatedAt ?? null,
    updatedBy: s.raw?.updatedBy ?? null,
  };
}

export const GET = (req: NextRequest) => withAdmin(req, async (db) => NextResponse.json(await view(db)));

/**
 * Saves settings. Send any of planLimits, monitorLimits, deploymentLimits, chains, site; each one you send replaces
 * that section whole (so to clear an override, leave it out of the section).
 */
export const PUT = (req: NextRequest) =>
  withAdmin(req, async (db, owner) => {
    await saveSettings(db, await readJson(req), owner);
    return NextResponse.json(await view(db));
  });
