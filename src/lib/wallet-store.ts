import { create } from "zustand";
import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  type Address,
} from "viem";
import { avalancheFuji, avalanche } from "viem/chains";

export { avalancheFuji, avalanche };

export type NetworkKey = "fuji" | "avalanche-mainnet";

export const NETWORKS = {
  fuji: { key: "fuji" as const, label: "Fuji testnet", short: "Fuji", chain: avalancheFuji, mainnet: false },
  "avalanche-mainnet": {
    key: "avalanche-mainnet" as const,
    label: "Avalanche mainnet",
    short: "Mainnet",
    chain: avalanche,
    mainnet: true,
  },
};

export function networkForChainId(chainId: number | null) {
  return Object.values(NETWORKS).find((n) => n.chain.id === chainId) ?? null;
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
    const net = NETWORKS[target ?? get().network];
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
                blockExplorerUrls: [chain.blockExplorers.default.url],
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
    chain: NETWORKS[network].chain,
    transport: custom(provider),
  });
}

export function getViemPublicClient(network: NetworkKey = "fuji") {
  return createPublicClient({
    chain: NETWORKS[network].chain,
    transport: http(),
  });
}
