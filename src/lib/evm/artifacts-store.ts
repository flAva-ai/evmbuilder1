import { create } from "zustand";
import type { CompileResponse } from "@/types/flow";
import { guardedFetch } from "@/lib/api-client";

/**
 * One shared compile of the current contract for the Tools tab (tests, gas and size, verification, upgrades, front end).
 * Every tool reads the same result, so using five tools costs one compile, not five.
 */
interface ArtifactsState {
  key: string;
  status: "idle" | "loading" | "ready" | "error";
  data: CompileResponse | null;
  error: string | null;
  ensure: (code: string, contractName: string) => Promise<CompileResponse | null>;
}

const keyOf = (code: string, name: string) => `${name}\n${code}`;

export const useArtifacts = create<ArtifactsState>((set, get) => ({
  key: "",
  status: "idle",
  data: null,
  error: null,
  ensure: async (code, name) => {
    const key = keyOf(code, name);
    const cur = get();
    if (cur.key === key && cur.status === "ready" && cur.data?.detail) return cur.data;
    if (cur.key === key && cur.status === "loading") return null;
    set({ key, status: "loading", error: null, data: null });
    try {
      const res = await guardedFetch("/api/compile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, contractName: name, detail: true }) });
      const j = (await res.json().catch(() => ({}))) as Partial<CompileResponse> & { error?: string; details?: string[] };
      if (!res.ok) throw new Error(j.details?.[0] ?? j.error ?? `Compile failed (${res.status})`);
      if (get().key !== key) return null; // the contract changed while compiling
      set({ status: "ready", data: j as CompileResponse });
      return j as CompileResponse;
    } catch (e) {
      if (get().key === key) set({ status: "error", error: e instanceof Error ? e.message : "Compile failed" });
      return null;
    }
  },
}));

/** True when `data` was compiled from exactly this code and contract. */
export const isCurrent = (state: Pick<ArtifactsState, "key" | "status">, code: string, name: string) => state.status === "ready" && state.key === keyOf(code, name);
