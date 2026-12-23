import { create } from "zustand";
import type { Abi } from "viem";

/**
 * What the Deploy tab hands to the Interact tab: the ABI of the contract just compiled and, once it is
 * deployed, its address, so you can test a contract the moment it exists.
 */
interface InteractState {
  abi: Abi | null;
  abiName: string;
  /** Address and network the contract was deployed to from this page. */
  address: string | null;
  addressNetwork: string | null;
  /** ABI-encoded constructor arguments (hex, no 0x) of that deployment, for explorer verification. */
  ctorArgs: string;
  setCompiled: (abi: Abi, name: string) => void;
  setDeployed: (address: string, network: string, ctorArgs?: string) => void;
  clearDeployed: () => void;
}

export const useInteractStore = create<InteractState>((set) => ({
  abi: null,
  abiName: "",
  address: null,
  addressNetwork: null,
  ctorArgs: "",
  setCompiled: (abi, abiName) => set({ abi, abiName, address: null, addressNetwork: null, ctorArgs: "" }),
  setDeployed: (address, addressNetwork, ctorArgs = "") => set({ address, addressNetwork, ctorArgs }),
  clearDeployed: () => set({ address: null, addressNetwork: null, ctorArgs: "" }),
}));
