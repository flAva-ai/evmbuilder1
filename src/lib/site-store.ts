import { create } from "zustand";
import { applyChainOverrides, type ChainOverride } from "@/lib/chains";

interface SiteState {
  loaded: boolean;
  banner: string;
  bannerLevel: "info" | "warning";
  maintenance: boolean;
  signupsOpen: boolean;
  /** Goes up each time the admin's chain settings are applied, so pickers can re-render. */
  version: number;
  load: () => Promise<void>;
}

let started: Promise<void> | null = null;

/** The site-wide switches the admin sets (banner, maintenance, sign-ups) and chain overrides, fetched once per page load. */
export const useSiteStore = create<SiteState>((set, get) => ({
  loaded: false,
  banner: "",
  bannerLevel: "info",
  maintenance: false,
  signupsOpen: true,
  version: 0,
  load: () => {
    started ??= (async () => {
      try {
        const res = await fetch("/api/site", { cache: "no-store" });
        if (!res.ok) return;
        const j = (await res.json()) as { banner?: string; bannerLevel?: "info" | "warning"; maintenance?: boolean; signupsOpen?: boolean; chains?: Record<string, ChainOverride> };
        applyChainOverrides(j.chains);
        set({ banner: j.banner ?? "", bannerLevel: j.bannerLevel === "warning" ? "warning" : "info", maintenance: !!j.maintenance, signupsOpen: j.signupsOpen !== false, version: get().version + 1 });
      } catch {
        /* offline: keep the built-in chains and show nothing */
      } finally {
        set({ loaded: true });
      }
    })();
    return started;
  },
}));

/** Re-renders a component when the admin's chain settings arrive. */
export function useChainsVersion() {
  return useSiteStore((s) => s.version);
}
