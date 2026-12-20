import { create } from "zustand";

export interface QuotaNotice {
  message: string;
  feature: string;
  limit: number;
  used: number;
  plan: "free" | "pro";
  resetsAt: number;
}

export interface UsageSummary {
  plan: "free" | "pro";
  planUntil: number | null;
  canManageBilling?: boolean;
  cancelAtPeriodEnd?: boolean;
  resetsAt: number;
  features: { feature: string; label: string; used: number; limit: number | null }[];
}

interface UsageState {
  notice: QuotaNotice | null;
  summary: UsageSummary | null;
  loading: boolean;
  showQuota: (n: QuotaNotice | null) => void;
  refresh: () => Promise<void>;
}

export const useUsageStore = create<UsageState>((set) => ({
  notice: null,
  summary: null,
  loading: false,
  showQuota: (notice) => set({ notice }),
  refresh: async () => {
    set({ loading: true });
    try {
      const res = await fetch("/api/usage", { cache: "no-store" });
      if (res.ok) set({ summary: (await res.json()) as UsageSummary });
    } catch {
      /* the meter is a convenience; ignore */
    } finally {
      set({ loading: false });
    }
  },
}));
