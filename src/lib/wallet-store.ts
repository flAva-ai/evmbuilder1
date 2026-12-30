import { create } from "zustand";
import {
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  http,
  type Address,
  type Chain,
} from "viem";
import { avalancheFuji, avalanche } from "viem/chains";
import { CHAINS, onChainsChanged } from "@/lib/chains";

export { avalancheFuji, avalanche };

export type NetworkKey = string;

export interface NetworkConfig {
  key: NetworkKey;
  label: string;
  short: string;
  chain: Chain;
  /** Real funds are at stake: deploys need an explicit confirmation. */
  mainnet: boolean;
  /** An Avalanche L1 (or other EVM chain) the user added themselves. */
  custom?: boolean;
}

function builtinNetworks(): Record<string, NetworkConfig> {
  return Object.fromEntries(
    CHAINS.map((c) => [
      c.key,
      {
        key: c.key,
        label: c.label,
        short: c.short,
        // Use the same explorer and RPC the generated scripts use, so the UI and scripts agree.
        chain: {
          ...c.chain,
          rpcUrls: { default: { http: [c.rpcUrl] } },
          blockExplorers: { default: { name: "Explorer", url: c.explorer } },
        } as Chain,
        mainnet: c.mainnet,
      } satisfies NetworkConfig,
    ]),
  );
}
export const BUILTIN_NETWORKS: Record<string, NetworkConfig> = builtinNetworks();
// An admin RPC/explorer override changes the shared chain list; refresh these copies in place so every importer sees it.
onChainsChanged(() => Object.assign(BUILTIN_NETWORKS, builtinNetworks()));
/** Kept for existing imports: the two built-in networks. */
export const NETWORKS = BUILTIN_NETWORKS;

/** What the user types in to add their own L1. */
export interface CustomNetworkInput {
  name: string;
  rpcUrl: string;
  chainId: string | number;
  symbol: string;
  explorerUrl?: string;
  /** Treat as real money (default true; turn off for a test L1). */
  mainnet?: boolean;
}

export type CustomNetworkResult =
  | { ok: true; network: NetworkConfig }
  | { ok: false; error: string };

/** Validates the form and builds a viem chain. Pure, so it can be tested without a browser. */
export function buildCustomNetwork(input: CustomNetworkInput): CustomNetworkResult {
  const name = input.name.trim();
  if (!name) return { ok: false, error: "Give the network a name." };
  if (name.length > 40) return { ok: false, error: "Keep the name under 40 characters." };

  const idStr = String(input.chainId).trim();
  if (!/^\d+$/.test(idStr)) return { ok: false, error: "Chain ID must be a whole number." };
  const id = Number(idStr);
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, error: "Chain ID must be a positive number." };
  if (CHAINS.some((c) => c.chain.id === id) || id === avalanche.id || id === avalancheFuji.id) {
    return { ok: false, error: "That chain ID is already built in; pick it from the network list." };
  }

  let rpc: URL;
  try {
    rpc = new URL(input.rpcUrl.trim());
  } catch {
    return { ok: false, error: "The RPC URL isn't a valid URL (it should look like https://…/ext/bc/<blockchainID>/rpc)." };
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(rpc.hostname);
  if (rpc.protocol !== "https:" && !(rpc.protocol === "http:" && local)) {
    return { ok: false, error: "The RPC URL must use https (http is only allowed for localhost)." };
  }
  if (rpc.username || rpc.password) return { ok: false, error: "Don't put credentials in the RPC URL." };

  const symbol = input.symbol.trim();
  if (!/^[A-Za-z0-9$]{1,11}$/.test(symbol)) {
    return { ok: false, error: "The token symbol should be 1–11 letters or digits (for example AVAX)." };
  }

  let explorer: string | undefined;
  if (input.explorerUrl?.trim()) {
    try {
      const u = new URL(input.explorerUrl.trim());
      if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
      explorer = u.toString().replace(/\/$/, "");
    } catch {
      return { ok: false, error: "The explorer URL isn't a valid URL." };
    }
  }

  const chain = defineChain({
    id,
    name,
    nativeCurrency: { name: symbol, symbol, decimals: 18 },
    rpcUrls: { default: { http: [rpc.toString()] } },
    ...(explorer ? { blockExplorers: { default: { name: "Explorer", url: explorer } } } : {}),
  });
  return {
    ok: true,
    network: { key: `l1-${id}`, label: name, short: name.length > 14 ? `${name.slice(0, 13)}…` : name, chain, mainnet: input.mainnet !== false, custom: true },
  };
}

/** Explorer base URL for a network, or null when an L1 has none. */
export function explorerUrl(net: NetworkConfig): string | null {
  return net.chain.blockExplorers?.default.url ?? null;
}

const CUSTOM_KEY = "afb.networks.v1";

interface StoredNetwork {
  name: string;
  rpcUrl: string;
  chainId: number;
  symbol: string;
  explorerUrl?: string;
  mainnet: boolean;
}

function loadCustom(): NetworkConfig[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(CUSTOM_KEY) ?? "[]") as StoredNetwork[];
    if (!Array.isArray(raw)) return [];
    const out: NetworkConfig[] = [];
    for (const r of raw) {
      const res = buildCustomNetwork({ ...r });
      if (res.ok) out.push(res.network);
    }
    return out;
  } catch {
    return [];
  }
}

function saveCustom(list: NetworkConfig[]) {
  try {
    const rows: StoredNetwork[] = list.map((n) => ({
      name: n.label,
      rpcUrl: n.chain.rpcUrls.default.http[0],
      chainId: n.chain.id,
      symbol: n.chain.nativeCurrency.symbol,
      explorerUrl: n.chain.blockExplorers?.default.url,
      mainnet: n.mainnet,
    }));
    window.localStorage.setItem(CUSTOM_KEY, JSON.stringify(rows));
  } catch {
    /* best effort: the network still works for this session */
  }
}

export function networkForChainId(chainId: number | null, custom: NetworkConfig[] = []) {
  return [...Object.values(BUILTIN_NETWORKS), ...custom].find((n) => n.chain.id === chainId) ?? null;
}

/** Looks a network up by key; falls back to Fuji if a saved choice no longer exists. */
export function resolveNetwork(key: NetworkKey, custom: NetworkConfig[]): NetworkConfig {
  return BUILTIN_NETWORKS[key] ?? custom.find((n) => n.key === key) ?? BUILTIN_NETWORKS.fuji;
}

type EthereumProvider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, handler: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
};

declare global {
  interface Window {
    ethereum?: EthereumProvider;
  }
}

function getProvider(): EthereumProvider | null {
  if (typeof window === "undefined") return null;
  return window.ethereum ?? null;
}

interface WalletState {
  address: Address | null;
  chainId: number | null;
  connecting: boolean;
  error: string | null;
  /** The network the user wants to deploy to (the wallet must be on the same one). */
  network: NetworkKey;
  /** L1s the user added (kept in this browser). */
  customNetworks: NetworkConfig[];
  loadCustomNetworks: () => void;
  addCustomNetwork: (input: CustomNetworkInput) => CustomNetworkResult;
  removeCustomNetwork: (key: NetworkKey) => void;
  /** Resolved config for the selected network. */
  currentNetwork: () => NetworkConfig;

  setNetwork: (network: NetworkKey) => void;
  switchNetwork: (network?: NetworkKey) => Promise<void>;
  connect: () => Promise<void>;
  disconnect: () => void;
  switchToFuji: () => Promise<void>;
  clearError: () => void;
  _initListeners: () => void;
}

let listenersInitialized = false;

export const useWalletStore = create<WalletState>((set, get) => ({
  address: null,
  chainId: null,
  connecting: false,
  error: null,
  network: "fuji",
  customNetworks: [],

  loadCustomNetworks: () => set({ customNetworks: loadCustom() }),
  addCustomNetwork: (input) => {
    const res = buildCustomNetwork(input);
    if (!res.ok) return res;
    const rest = get().customNetworks.filter((n) => n.chain.id !== res.network.chain.id);
    const list = [...rest, res.network];
    saveCustom(list);
    set({ customNetworks: list, network: res.network.key });
    return res;
  },
  removeCustomNetwork: (key) => {
    const list = get().customNetworks.filter((n) => n.key !== key);
    saveCustom(list);
    set({ customNetworks: list, network: get().network === key ? "fuji" : get().network });
  },
  currentNetwork: () => resolveNetwork(get().network, get().customNetworks),

  setNetwork: (network) => set({ network }),

  connect: async () => {
    const provider = getProvider();
    if (!provider) {
      set({
        error:
          "No wallet found. Install MetaMask or Core to connect.",
      });
      return;
    }
    set({ connecting: true, error: null });
    try {
      const accounts = (await provider.request({
        method: "eth_requestAccounts",
      })) as string[];
      const chainIdHex = (await provider.request({
        method: "eth_chainId",
      })) as string;
      set({
        address: (accounts[0] as Address) ?? null,
        chainId: parseInt(chainIdHex, 16),
        connecting: false,
      });
      get()._initListeners();
    } catch (e) {
      set({
        connecting: false,
        error: e instanceof Error ? e.message : "Connection was rejected.",
      });
    }
  },

  disconnect: () => set({ address: null, chainId: null, error: null }),

  switchToFuji: () => get().switchNetwork("fuji"),

  switchNetwork: async (target) => {
    const provider = getProvider();
    if (!provider) return;
    const net = resolveNetwork(target ?? get().network, get().customNetworks);
    const chain = net.chain;
    const hex = `0x${chain.id.toString(16)}`;
    try {
      await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
    } catch (switchError) {
      const err = switchError as { code?: number };
      if (err?.code === 4902) {
        try {
          await provider.request({
            method: "wallet_addEthereumChain",
            params: [
              {
                chainId: hex,
                chainName: chain.name,
                nativeCurrency: chain.nativeCurrency,
                rpcUrls: [chain.rpcUrls.default.http[0]],
                ...(chain.blockExplorers ? { blockExplorerUrls: [chain.blockExplorers.default.url] } : {}),
              },
            ],
          });
        } catch (addError) {
          set({ error: addError instanceof Error ? addError.message : `Failed to add ${net.label}.` });
        }
      } else {
        set({
          error: switchError instanceof Error ? switchError.message : "Failed to switch network.",
        });
      }
    }
  },

  clearError: () => set({ error: null }),

  _initListeners: () => {
    if (listenersInitialized) return;
    const provider = getProvider();
    if (!provider?.on) return;
    listenersInitialized = true;
    provider.on("accountsChanged", (...args: unknown[]) => {
      const accounts = args[0] as string[];
      useWalletStore.setState({ address: (accounts?.[0] as Address) ?? null });
    });
    provider.on("chainChanged", (...args: unknown[]) => {
      const hex = args[0] as string;
      useWalletStore.setState({ chainId: parseInt(hex, 16) });
    });
  },
}));

export function getViemWalletClient(address: Address, network: NetworkKey = "fuji") {
  const provider = getProvider();
  if (!provider) throw new Error("No wallet found");
  return createWalletClient({
    account: address,
    chain: resolveNetwork(network, useWalletStore.getState().customNetworks).chain,
    transport: custom(provider),
  });
}

export function getViemPublicClient(network: NetworkKey = "fuji") {
  return createPublicClient({
    chain: resolveNetwork(network, useWalletStore.getState().customNetworks).chain,
    transport: http(),
  });
}
