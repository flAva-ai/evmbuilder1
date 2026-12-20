import type { FlowEdge, FlowNode, FlowNodeType } from "@/types/flow";

/**
 * Persistence for saved flows.
 *
 * Everything the UI needs goes through `FlowRepository`. The default implementation keeps flows in
 * this browser's localStorage; a Supabase-backed implementation can replace it later without
 * touching any component (only `getRepository` needs to change).
 */

export const FILE_APP = "avalanche-flow-builder";
export const FILE_VERSION = 1;
export const MAX_FLOW_FILE_BYTES = 5 * 1024 * 1024;

export interface FlowSnapshot {
  title: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  deployTarget: string | null;
}

export interface SavedFlow extends FlowSnapshot {
  id: string;
  createdAt: number;
  updatedAt: number;
}

/** Lightweight row for lists, so a list never has to carry every node. */
export interface SavedFlowSummary {
  id: string;
  title: string;
  nodeCount: number;
  updatedAt: number;
}

/** All methods are async so a network-backed implementation fits the same interface. */
export interface FlowRepository {
  list(): Promise<SavedFlowSummary[]>;
  get(id: string): Promise<SavedFlow | null>;
  /** Creates (no id) or updates (id given) and returns the stored flow. */
  save(snapshot: FlowSnapshot, id?: string): Promise<SavedFlow>;
  rename(id: string, title: string): Promise<void>;
  remove(id: string): Promise<void>;
  loadDraft(): Promise<FlowSnapshot | null>;
  saveDraft(snapshot: FlowSnapshot | null): Promise<void>;
}

/* ------------------------------------------------------------------ */
/* Validation (used for files and for anything read back from storage) */
/* ------------------------------------------------------------------ */

const NODE_TYPES: ReadonlySet<string> = new Set<FlowNodeType>([
  "contract",
  "variable",
  "struct",
  "mapping",
  "function",
  "modifier",
  "event",
  "custom",
  "note",
  "sol-program",
  "sol-account",
  "sol-type",
  "sol-instruction",
  "sol-pda",
  "sol-event",
  "sol-error",
  "sol-custom",
]);

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export type ParseResult<T> = { ok: true; value: T; warnings: string[] } | { ok: false; error: string };

/** Checks the shape of a snapshot. Drops edges that point at missing nodes rather than failing. */
export function validateSnapshot(raw: unknown): ParseResult<FlowSnapshot> {
  if (!isObj(raw)) return { ok: false, error: "The file is not a flow (expected a JSON object)." };
  if (!Array.isArray(raw.nodes)) return { ok: false, error: "The file has no \"nodes\" list." };
  if (!Array.isArray(raw.edges)) return { ok: false, error: "The file has no \"edges\" list." };
  if (raw.nodes.length > 2000) return { ok: false, error: "That flow has too many nodes (limit 2000)." };

  const warnings: string[] = [];
  const nodes: FlowNode[] = [];
  const ids = new Set<string>();
  for (const [i, n] of raw.nodes.entries()) {
    if (!isObj(n) || typeof n.id !== "string" || !n.id) {
      return { ok: false, error: `Node ${i + 1} has no id.` };
    }
    if (typeof n.type !== "string" || !NODE_TYPES.has(n.type)) {
      return { ok: false, error: `Node "${n.id}" has an unknown type${typeof n.type === "string" ? ` "${n.type}"` : ""}.` };
    }
    if (ids.has(n.id)) return { ok: false, error: `Two nodes share the id "${n.id}".` };
    const pos = n.position;
    if (!isObj(pos) || typeof pos.x !== "number" || typeof pos.y !== "number" || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
      return { ok: false, error: `Node "${n.id}" has no valid position.` };
    }
    if (!isObj(n.data)) return { ok: false, error: `Node "${n.id}" has no data.` };
    ids.add(n.id);
    // Keep only the fields we own; React Flow re-derives measured sizes and selection.
    nodes.push({ id: n.id, type: n.type as FlowNodeType, position: { x: pos.x, y: pos.y }, data: n.data } as unknown as FlowNode);
  }

  const edges: FlowEdge[] = [];
  let dropped = 0;
  const edgeIds = new Set<string>();
  for (const e of raw.edges) {
    if (!isObj(e) || typeof e.source !== "string" || typeof e.target !== "string" || !ids.has(e.source) || !ids.has(e.target)) {
      dropped++;
      continue;
    }
    let id = typeof e.id === "string" && e.id ? e.id : `e-${e.source}-${e.target}`;
    while (edgeIds.has(id)) id += "_";
    edgeIds.add(id);
    const edge: FlowEdge = { id, source: e.source, target: e.target };
    if (typeof e.sourceHandle === "string") edge.sourceHandle = e.sourceHandle;
    if (typeof e.targetHandle === "string") edge.targetHandle = e.targetHandle;
    if (typeof e.type === "string") edge.type = e.type;
    if (typeof e.animated === "boolean") edge.animated = e.animated;
    if (isObj(e.style)) edge.style = e.style as FlowEdge["style"];
    edges.push(edge);
  }
  if (dropped) warnings.push(`${dropped} connection${dropped === 1 ? " was" : "s were"} skipped because ${dropped === 1 ? "it pointed" : "they pointed"} at missing nodes.`);

  const title = typeof raw.title === "string" && raw.title.trim() ? raw.title.trim().slice(0, 120) : "Untitled flow";
  const deployTarget = typeof raw.deployTarget === "string" ? raw.deployTarget : null;
  return { ok: true, value: { title, nodes, edges, deployTarget }, warnings };
}

/* ------------------------------------------------------------------ */
/* File export / import                                                */
/* ------------------------------------------------------------------ */

export function serializeFlowFile(snapshot: FlowSnapshot): string {
  return JSON.stringify(
    {
      app: FILE_APP,
      version: FILE_VERSION,
      exportedAt: new Date().toISOString(),
      title: snapshot.title,
      deployTarget: snapshot.deployTarget,
      // Strip transient UI state (selection, measured size, drag flags) so files stay small and diffable.
      nodes: snapshot.nodes.map((n) => ({ id: n.id, type: n.type, position: n.position, data: n.data })),
      edges: snapshot.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        ...(e.sourceHandle ? { sourceHandle: e.sourceHandle } : {}),
        ...(e.targetHandle ? { targetHandle: e.targetHandle } : {}),
        ...(e.type ? { type: e.type } : {}),
        ...(e.animated ? { animated: e.animated } : {}),
        ...(e.style ? { style: e.style } : {}),
      })),
    },
    null,
    2,
  );
}

export function parseFlowFile(text: string): ParseResult<FlowSnapshot> {
  if (text.length > MAX_FLOW_FILE_BYTES) return { ok: false, error: "That file is larger than 5 MB." };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "That file is not valid JSON. Flow files end in .flow.json." };
  }
  if (isObj(raw) && raw.app !== undefined && raw.app !== FILE_APP) {
    return { ok: false, error: "That JSON file was not made by this app." };
  }
  if (isObj(raw) && typeof raw.version === "number" && raw.version > FILE_VERSION) {
    return { ok: false, error: "That file was saved by a newer version of the app. Update and try again." };
  }
  return validateSnapshot(raw);
}

export function flowFileName(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "flow"}.flow.json`;
}

/* ------------------------------------------------------------------ */
/* localStorage implementation                                         */
/* ------------------------------------------------------------------ */

const INDEX_KEY = "afb.flows.v1";
const DRAFT_KEY = "afb.draft.v1";

function readJSON(key: string): unknown {
  try {
    const s = window.localStorage.getItem(key);
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
}

function writeJSON(key: string, value: unknown) {
  // Throws on quota or blocked storage; callers surface that to the user.
  window.localStorage.setItem(key, JSON.stringify(value));
}

function newId() {
  const c = typeof crypto !== "undefined" ? crypto : undefined;
  return c?.randomUUID ? c.randomUUID() : `f_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function stripNodes(nodes: FlowNode[]): FlowNode[] {
  return nodes.map((n) => ({ id: n.id, type: n.type, position: n.position, data: n.data }) as FlowNode);
}

function cleanSnapshot(s: FlowSnapshot): FlowSnapshot {
  return {
    title: s.title,
    deployTarget: s.deployTarget,
    nodes: stripNodes(s.nodes),
    edges: s.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle, targetHandle: e.targetHandle, type: e.type, animated: e.animated, style: e.style })),
  };
}

export class LocalFlowRepository implements FlowRepository {
  private readAll(): SavedFlow[] {
    const raw = readJSON(INDEX_KEY);
    if (!Array.isArray(raw)) return [];
    const out: SavedFlow[] = [];
    for (const item of raw) {
      if (!isObj(item) || typeof item.id !== "string") continue;
      const v = validateSnapshot(item);
      if (!v.ok) continue; // skip a corrupt entry instead of losing the whole list
      out.push({
        ...v.value,
        id: item.id,
        createdAt: typeof item.createdAt === "number" ? item.createdAt : 0,
        updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : 0,
      });
    }
    return out;
  }

  private writeAll(flows: SavedFlow[]) {
    try {
      writeJSON(INDEX_KEY, flows);
    } catch {
      throw new Error("Couldn't save in this browser (storage is full or blocked). Export the flow to a file instead.");
    }
  }

  async list() {
    return this.readAll()
      .map((f) => ({ id: f.id, title: f.title, nodeCount: f.nodes.length, updatedAt: f.updatedAt }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async get(id: string) {
    return this.readAll().find((f) => f.id === id) ?? null;
  }

  async save(snapshot: FlowSnapshot, id?: string) {
    const flows = this.readAll();
    const now = Date.now();
    const clean = cleanSnapshot(snapshot);
    const existing = id ? flows.find((f) => f.id === id) : undefined;
    const saved: SavedFlow = existing
      ? { ...existing, ...clean, updatedAt: now }
      : { ...clean, id: newId(), createdAt: now, updatedAt: now };
    this.writeAll(existing ? flows.map((f) => (f.id === saved.id ? saved : f)) : [...flows, saved]);
    return saved;
  }

  async rename(id: string, title: string) {
    const flows = this.readAll();
    const f = flows.find((x) => x.id === id);
    if (!f) return;
    f.title = title.trim().slice(0, 120) || f.title;
    f.updatedAt = Date.now();
    this.writeAll(flows);
  }

  async remove(id: string) {
    this.writeAll(this.readAll().filter((f) => f.id !== id));
  }

  async loadDraft() {
    const raw = readJSON(DRAFT_KEY);
    const v = validateSnapshot(raw);
    return v.ok && v.value.nodes.length > 0 ? v.value : null;
  }

  async saveDraft(snapshot: FlowSnapshot | null) {
    try {
      if (!snapshot || snapshot.nodes.length === 0) window.localStorage.removeItem(DRAFT_KEY);
      else writeJSON(DRAFT_KEY, cleanSnapshot(snapshot));
    } catch {
      /* the draft is best-effort */
    }
  }
}

export const localRepository = new LocalFlowRepository();

let repo: FlowRepository = localRepository;
/** The one place that decides where flows live: this browser by default, the user's account once signed in. */
export function getRepository(): FlowRepository {
  return repo;
}
export function setRepository(next: FlowRepository | null) {
  repo = next ?? localRepository;
}
