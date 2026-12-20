import { create } from "zustand";
import {
  getRepository,
  localRepository,
  parseFlowFile,
  serializeFlowFile,
  flowFileName,
  type FlowSnapshot,
  type SavedFlowSummary,
} from "@/lib/flow-persistence";
import { useFlowStore } from "@/lib/flow-store";
import { useAuthStore } from "@/lib/auth-store";

const CURRENT_KEY = "afb.current.v1";
const UPLOADED_KEY = "afb.uploaded.v1";

function readUploaded(): Set<string> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(UPLOADED_KEY) ?? "[]");
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}
function writeUploaded(ids: Set<string>) {
  try {
    window.localStorage.setItem(UPLOADED_KEY, JSON.stringify([...ids]));
  } catch {
    /* best effort */
  }
}

function readCurrent(): string | null {
  try {
    return window.localStorage.getItem(CURRENT_KEY);
  } catch {
    return null;
  }
}
function writeCurrent(id: string | null) {
  try {
    if (id) window.localStorage.setItem(CURRENT_KEY, id);
    else window.localStorage.removeItem(CURRENT_KEY);
  } catch {
    /* best effort */
  }
}

function snapshotNow(): FlowSnapshot {
  const s = useFlowStore.getState();
  return { title: s.flowTitle, nodes: s.nodes, edges: s.edges, deployTarget: s.deployTarget };
}

/** What counts as "changed since the last save": content and layout, not selection or measured sizes. */
export function signature(s: FlowSnapshot): string {
  return JSON.stringify([
    s.title,
    s.deployTarget,
    s.nodes.map((n) => [n.id, n.type, Math.round(n.position.x), Math.round(n.position.y), n.data]),
    s.edges.map((e) => [e.id, e.source, e.target, e.sourceHandle, e.targetHandle]),
  ]);
}

interface SavedFlowsState {
  ready: boolean;
  flows: SavedFlowSummary[];
  /** Id of the saved flow the canvas is currently tied to, or null for an unsaved flow. */
  currentId: string | null;
  /** True when the canvas differs from what was last saved (or is a non-empty unsaved flow). */
  dirty: boolean;
  /** Set once if a draft from a previous visit was put back on the canvas. */
  restoredDraft: boolean;
  error: string | null;
  notice: string | null;

  init: () => Promise<void>;
  refresh: () => Promise<void>;
  save: () => Promise<void>;
  saveAs: (title?: string) => Promise<void>;
  open: (id: string) => Promise<void>;
  rename: (id: string, title: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  newFlow: () => void;
  exportFile: () => void;
  importFile: (file: File) => Promise<void>;
  /** Copies flows saved in this browser into the signed-in account (each one once). */
  copyBrowserFlowsToAccount: () => Promise<void>;
  /** Number of browser-saved flows not yet copied to the account. */
  pendingLocal: number;
  refreshPendingLocal: () => Promise<void>;
  dismissMessages: () => void;
}

let savedSig: string | null = null; // signature of the last saved state of currentId
let started = false;

export const useSavedFlowsStore = create<SavedFlowsState>((set, get) => {
  const fail = (e: unknown) => set({ error: e instanceof Error ? e.message : "Something went wrong.", notice: null });
  const recomputeDirty = () => {
    const snap = snapshotNow();
    const { currentId } = get();
    const dirty = currentId ? savedSig !== signature(snap) : snap.nodes.length > 0;
    if (dirty !== get().dirty) set({ dirty });
  };

  return {
    ready: false,
    flows: [],
    currentId: null,
    dirty: false,
    restoredDraft: false,
    pendingLocal: 0,
    error: null,
    notice: null,

    init: async () => {
      if (started) return;
      started = true;
      const repo = getRepository();
      try {
        const flows = await repo.list();
        let currentId = readCurrent();
        if (currentId && !flows.some((f) => f.id === currentId)) currentId = null;
        const canvasEmpty = useFlowStore.getState().nodes.length === 0;
        let restored = false;
        if (canvasEmpty) {
          const draft = await repo.loadDraft();
          if (draft) {
            useFlowStore.getState().loadFlow(draft, { relayout: false });
            restored = true;
          } else {
            currentId = null;
          }
        }
        savedSig = null;
        if (currentId) {
          const saved = await repo.get(currentId);
          savedSig = saved ? signature(saved) : null;
          if (!saved) currentId = null;
        }
        set({ flows, currentId, restoredDraft: restored, ready: true });
        recomputeDirty();
      } catch (e) {
        fail(e);
        set({ ready: true });
      }

      // Signing in or out switches where flows live, so the open flow no longer maps to a stored one.
      let lastAddress = useAuthStore.getState().address;
      useAuthStore.subscribe((a) => {
        if (a.address === lastAddress) return;
        lastAddress = a.address;
        writeCurrent(null);
        savedSig = null;
        set({ currentId: null, flows: [] });
        void get().refresh();
        void get().refreshPendingLocal();
        recomputeDirty();
      });
      void get().refreshPendingLocal();

      // Keep the draft and the "unsaved changes" flag current. Debounced so dragging stays cheap.
      let timer: ReturnType<typeof setTimeout> | null = null;
      const onChange = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          void repo.saveDraft(snapshotNow());
          recomputeDirty();
        }, 400);
      };
      useFlowStore.subscribe((state, prev) => {
        if (
          state.nodes !== prev.nodes ||
          state.edges !== prev.edges ||
          state.flowTitle !== prev.flowTitle ||
          state.deployTarget !== prev.deployTarget
        ) {
          onChange();
        }
      });
      // Flush on tab close so the last edit isn't lost to the debounce.
      window.addEventListener("pagehide", () => {
        if (timer) clearTimeout(timer);
        void repo.saveDraft(snapshotNow());
      });
    },

    refresh: async () => {
      try {
        set({ flows: await getRepository().list() });
      } catch (e) {
        fail(e);
      }
    },

    save: async () => {
      const { currentId } = get();
      if (!currentId) return get().saveAs();
      try {
        const snap = snapshotNow();
        const saved = await getRepository().save(snap, currentId);
        savedSig = signature(saved);
        set({ currentId: saved.id, error: null, notice: `Saved "${saved.title}"` });
        await get().refresh();
        recomputeDirty();
      } catch (e) {
        fail(e);
      }
    },

    saveAs: async (title) => {
      try {
        if (title) useFlowStore.getState().setFlowTitle(title);
        const saved = await getRepository().save(snapshotNow());
        writeCurrent(saved.id);
        savedSig = signature(saved);
        set({ currentId: saved.id, error: null, notice: `Saved "${saved.title}"` });
        await get().refresh();
        recomputeDirty();
      } catch (e) {
        fail(e);
      }
    },

    open: async (id) => {
      try {
        const flow = await getRepository().get(id);
        if (!flow) {
          set({ error: "That flow no longer exists." });
          await get().refresh();
          return;
        }
        useFlowStore.getState().loadFlow(flow, { relayout: false });
        writeCurrent(flow.id);
        savedSig = signature(flow);
        set({ currentId: flow.id, error: null, notice: `Opened "${flow.title}"` });
        recomputeDirty();
      } catch (e) {
        fail(e);
      }
    },

    rename: async (id, title) => {
      try {
        await getRepository().rename(id, title);
        if (id === get().currentId) {
          useFlowStore.getState().setFlowTitle(title);
          const saved = await getRepository().get(id);
          if (saved) savedSig = signature({ ...saved, title: useFlowStore.getState().flowTitle });
        }
        await get().refresh();
        recomputeDirty();
      } catch (e) {
        fail(e);
      }
    },

    remove: async (id) => {
      try {
        await getRepository().remove(id);
        if (id === get().currentId) {
          // The canvas keeps its content as an unsaved flow; nothing the user is looking at disappears.
          writeCurrent(null);
          savedSig = null;
          set({ currentId: null });
        }
        set({ notice: "Deleted" });
        await get().refresh();
        recomputeDirty();
      } catch (e) {
        fail(e);
      }
    },

    newFlow: () => {
      useFlowStore.setState({ nodes: [], edges: [], deployTarget: null, selectedNodeId: null, flowTitle: "Untitled flow" });
      writeCurrent(null);
      savedSig = null;
      set({ currentId: null, dirty: false });
    },

    exportFile: () => {
      const snap = snapshotNow();
      const blob = new Blob([serializeFlowFile(snap)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = flowFileName(snap.title);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      set({ notice: `Exported ${a.download}`, error: null });
    },

    importFile: async (file) => {
      try {
        const parsed = parseFlowFile(await file.text());
        if (!parsed.ok) {
          set({ error: parsed.error, notice: null });
          return;
        }
        useFlowStore.getState().loadFlow(parsed.value, { relayout: false });
        writeCurrent(null);
        savedSig = null;
        const extra = parsed.warnings.length ? ` ${parsed.warnings.join(" ")}` : "";
        set({ currentId: null, error: null, notice: `Loaded "${parsed.value.title}" from file.${extra}` });
        recomputeDirty();
      } catch (e) {
        fail(e);
      }
    },

    refreshPendingLocal: async () => {
      if (!useAuthStore.getState().address) return set({ pendingLocal: 0 });
      try {
        const done = readUploaded();
        const local = await localRepository.list();
        set({ pendingLocal: local.filter((f) => !done.has(f.id)).length });
      } catch {
        set({ pendingLocal: 0 });
      }
    },

    copyBrowserFlowsToAccount: async () => {
      if (!useAuthStore.getState().address) return;
      const done = readUploaded();
      let copied = 0;
      try {
        for (const row of await localRepository.list()) {
          if (done.has(row.id)) continue;
          const flow = await localRepository.get(row.id);
          if (!flow) continue;
          await getRepository().save(flow);
          done.add(row.id);
          writeUploaded(done); // after each one, so a failure halfway never causes duplicates on retry
          copied++;
        }
        set({ notice: copied ? `Copied ${copied} flow${copied === 1 ? "" : "s"} to your account` : "Nothing new to copy", error: null });
      } catch (e) {
        set({ error: `${e instanceof Error ? e.message : "Copy failed."} ${copied ? `${copied} copied before it stopped.` : ""}`.trim() });
      }
      await get().refresh();
      await get().refreshPendingLocal();
    },

    dismissMessages: () => set({ error: null, notice: null }),
  };
});
