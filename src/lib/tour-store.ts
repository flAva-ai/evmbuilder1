import { create } from "zustand";

export type TourId = "evm" | "solana";
const KEY = "afb.tour.done.v1";

function readDone(): Partial<Record<TourId, true>> {
  try {
    return JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Partial<Record<TourId, true>>;
  } catch {
    return {};
  }
}
function markDone(id: TourId) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...readDone(), [id]: true }));
  } catch {
    /* storage blocked: the tour just won't remember it finished */
  }
}
export const tourFinished = (id: TourId) => typeof window !== "undefined" && !!readDone()[id];

interface TourState {
  active: TourId | null;
  index: number;
  start: (id: TourId) => void;
  go: (index: number) => void;
  stop: (finished?: boolean) => void;
}

export const useTourStore = create<TourState>((set, get) => ({
  active: null,
  index: 0,
  start: (id) => set({ active: id, index: 0 }),
  go: (index) => set({ index: Math.max(0, index) }),
  stop: (finished) => {
    const id = get().active;
    if (finished && id) markDone(id);
    set({ active: null, index: 0 });
  },
}));
