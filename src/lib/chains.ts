import type { Chain } from "viem";
import {
  arbitrum,
  arbitrumSepolia,
  avalanche,
  avalancheFuji,
  base,
  baseSepolia,
  bsc,
  bscTestnet,
  linea,
  lineaSepolia,
  scroll,
  scrollSepolia,
  mainnet,
  optimism,
  optimismSepolia,
  polygon,
  polygonAmoy,
  sepolia,
} from "viem/chains";

/** One EVM chain the platform can deploy to out of the box. Shared by the browser and the server. */
export interface ChainInfo {
  key: string;
  label: string;
  short: string;
  /** Name used for the network in the generated Hardhat config and deploy command. */
  hardhatKey: string;
  chain: Chain;
  /** Real money chain: deploys need an explicit confirmation. */
  mainnet: boolean;
  family: "avalanche" | "ethereum" | "base" | "arbitrum" | "optimism" | "polygon" | "bnb" | "linea" | "scroll";
  /** Explorer base URL (viem's own default, or an override). */
  explorer: string;
  /** Public RPC used for the generated Hardhat config and script. */
  rpcUrl: string;
  /** Switched off by the site admin: hidden from pickers and refused by the server. */
  disabled?: boolean;
}

function info(
  key: string,
  label: string,
  short: string,
  hardhatKey: string,
  chain: Chain,
  isMainnet: boolean,
  family: ChainInfo["family"],
  extra: { explorer?: string; rpcUrl?: string } = {},
): ChainInfo {
  return {
    key,
    label,
    short,
    hardhatKey,
    chain,
    mainnet: isMainnet,
    family,
    explorer: extra.explorer ?? chain.blockExplorers!.default.url,
    rpcUrl: extra.rpcUrl ?? chain.rpcUrls.default.http[0],
  };
}

/** Order matters: it is the order shown in the pickers. Avalanche first, as the home chain. */
export const CHAINS: ChainInfo[] = [
  info("fuji", "Fuji testnet", "Fuji", "fuji", avalancheFuji, false, "avalanche", {
    explorer: "https://testnet.snowtrace.io",
    rpcUrl: "https://api.avax-test.network/ext/bc/C/rpc",
  }),
  info("avalanche-mainnet", "Avalanche mainnet", "Avalanche", "avalanche", avalanche, true, "avalanche", {
    explorer: "https://snowtrace.io",
    rpcUrl: "https://api.avax.network/ext/bc/C/rpc",
  }),
  info("sepolia", "Ethereum Sepolia", "Sepolia", "sepolia", sepolia, false, "ethereum", { rpcUrl: "https://ethereum-sepolia-rpc.publicnode.com" }),
  info("ethereum", "Ethereum mainnet", "Ethereum", "ethereum", mainnet, true, "ethereum", { rpcUrl: "https://ethereum-rpc.publicnode.com" }),
  info("base-sepolia", "Base Sepolia", "Base Sepolia", "base_sepolia", baseSepolia, false, "base"),
  info("base", "Base mainnet", "Base", "base", base, true, "base"),
  info("arbitrum-sepolia", "Arbitrum Sepolia", "Arb Sepolia", "arbitrum_sepolia", arbitrumSepolia, false, "arbitrum"),
  info("arbitrum", "Arbitrum One", "Arbitrum", "arbitrum", arbitrum, true, "arbitrum"),
  info("optimism-sepolia", "OP Sepolia", "OP Sepolia", "optimism_sepolia", optimismSepolia, false, "optimism"),
  info("optimism", "OP Mainnet", "Optimism", "optimism", optimism, true, "optimism"),
  info("polygon-amoy", "Polygon Amoy", "Amoy", "polygon_amoy", polygonAmoy, false, "polygon", { rpcUrl: "https://rpc-amoy.polygon.technology" }),
  info("polygon", "Polygon PoS", "Polygon", "polygon", polygon, true, "polygon", { rpcUrl: "https://polygon-rpc.com" }),
  info("bsc-testnet", "BNB testnet", "BNB testnet", "bsc_testnet", bscTestnet, false, "bnb"),
  info("bsc", "BNB Smart Chain", "BNB", "bsc", bsc, true, "bnb"),
  info("linea-sepolia", "Linea Sepolia", "Linea Sepolia", "linea_sepolia", lineaSepolia, false, "linea"),
  info("linea", "Linea mainnet", "Linea", "linea", linea, true, "linea"),
  info("scroll-sepolia", "Scroll Sepolia", "Scroll Sepolia", "scroll_sepolia", scrollSepolia, false, "scroll"),
  info("scroll", "Scroll mainnet", "Scroll", "scroll", scroll, true, "scroll"),
];

export const CHAIN_BY_KEY: Record<string, ChainInfo> = Object.fromEntries(CHAINS.map((c) => [c.key, c]));

/** What each chain ships with, so an admin override can be removed again. */
const DEFAULTS = new Map(CHAINS.map((c) => [c.key, { rpcUrl: c.rpcUrl, explorer: c.explorer }]));

/** The RPC and explorer each chain ships with (for the admin screen). */
export const chainDefaults = (key: string) => DEFAULTS.get(key);

/** Admin overrides for one chain. Anything left out keeps the built-in value. */
export interface ChainOverride {
  enabled?: boolean;
  rpcUrl?: string;
  explorer?: string;
}

const listeners = new Set<() => void>();
/** Lets modules that copied chain data at load time (wallet networks, deploy scripts) refresh it after an override. */
export function onChainsChanged(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Applies the admin's settings in place (the same objects are shared everywhere). Passing {} restores the defaults. */
export function applyChainOverrides(over: Record<string, ChainOverride> | undefined) {
  for (const c of CHAINS) {
    const d = DEFAULTS.get(c.key)!;
    const o = over?.[c.key];
    c.rpcUrl = o?.rpcUrl || d.rpcUrl;
    c.explorer = (o?.explorer || d.explorer).replace(/\/+$/, "");
    c.disabled = o?.enabled === false;
  }
  listeners.forEach((cb) => cb());
}

/** The chains users may pick right now. */
export const enabledChains = () => CHAINS.filter((c) => !c.disabled);

export const FAMILY_LABEL: Record<ChainInfo["family"], string> = {
  avalanche: "Avalanche",
  ethereum: "Ethereum",
  base: "Base",
  arbitrum: "Arbitrum",
  optimism: "Optimism",
  polygon: "Polygon",
  bnb: "BNB Chain",
  linea: "Linea",
  scroll: "Scroll",
};

/** Families in picker order, each with its testnet and mainnet. */
export function chainFamilies() {
  const order: ChainInfo["family"][] = ["avalanche", "ethereum", "base", "arbitrum", "optimism", "polygon", "bnb", "linea", "scroll"];
  // A family stays listed while at least one of its chains is on; a switched-off side falls back to the other.
  return order
    .map((family) => {
      const on = (m: boolean) => CHAINS.find((c) => c.family === family && c.mainnet === m && !c.disabled);
      const testnet = on(false);
      const mainnet = on(true);
      return { family, label: FAMILY_LABEL[family], testnet: (testnet ?? mainnet)!, mainnet: (mainnet ?? testnet)! };
    })
    .filter((f) => f.testnet);
}
