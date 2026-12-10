import { create } from "zustand";

interface DemoState {
  enabled: boolean;
  hydrated: boolean;
  toggle: () => void;
  setEnabled: (v: boolean) => void;
  hydrate: () => void; 
}

export const useDemoStore = create<DemoState>((set, get) => ({
  enabled: false,
  hydrated: false,

  toggle: () => {
    const next = !get().enabled;
    if (typeof window !== "undefined") {
      window.localStorage.setItem("demoMode", next ? "1" : "0");
    }
    set({ enabled: next });
  },

  setEnabled: (v) => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem("demoMode", v ? "1" : "0");
    }
    set({ enabled: v });
  },

  /** Call once on mount (client-only) to read URL param / localStorage without SSR mismatch. */
  hydrate: () => {
    if (get().hydrated || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("demo");
    const fromStorage = window.localStorage.getItem("demoMode");
    const enabled = fromQuery === "1" || (fromQuery === null && fromStorage === "1");
    set({ enabled, hydrated: true });
  },
}));
