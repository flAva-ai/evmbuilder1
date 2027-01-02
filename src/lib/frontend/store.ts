import { create } from "zustand";
import type {
  FrontendFlowState, FrontendNodeData, FrontendNodeType, FlowNode, FlowEdge, Row,
} from "@/types/frontend";

let seq = 0;
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(++seq).toString(36)}`;
export const rowId = () => `row-${Date.now().toString(36)}${(++seq).toString(36)}`;
export const row = (name: string, type: string, extra: Partial<Row> = {}): Row => ({ id: rowId(), name, type, ...extra });

/** First free slot on a grid, so a new node never lands on top of an existing one. */
function autoPosition(nodes: FlowNode[]): { x: number; y: number } {
  const W = 340, H = 520;
  for (let r = 0; r < 200; r++) {
    for (let c = 0; c < 4; c++) {
      const x = 40 + c * W, y = 40 + r * H;
      if (!nodes.some((n) => Math.abs(n.position.x - x) < W - 20 && Math.abs(n.position.y - y) < H - 60)) return { x, y };
    }
  }
  return { x: 40, y: 40 };
}

/** Next unused value like "Card2" so new nodes never collide with existing ones. */
function fresh(taken: Iterable<string>, base: string, sep = ""): string {
  const set = new Set(taken);
  if (!set.has(base)) return base;
  let i = 2;
  while (set.has(`${base}${sep}${i}`)) i++;
  return `${base}${sep}${i}`;
}
const names = (nodes: FlowNode[]) => nodes.map((n) => String((n.data as { name?: string }).name ?? ""));
const routes = (nodes: FlowNode[], type: FrontendNodeType) =>
  nodes.filter((n) => n.type === type).map((n) => String((n.data as { route?: string }).route ?? ""));

export function defaultData(type: FrontendNodeType, nodes: FlowNode[] = []): FrontendNodeData {
  switch (type) {
    case "page": {
      const first = !nodes.some((n) => n.type === "page");
      return {
        name: fresh(names(nodes), first ? "HomePage" : "NewPage"),
        route: first ? "" : fresh(routes(nodes, "page"), "new-page", "-"),
        client: false, state: [], jsx: "", imports: "",
      };
    }
    case "layout": {
      const first = !nodes.some((n) => n.type === "layout");
      return { name: fresh(names(nodes), first ? "RootLayout" : "SectionLayout"), route: first ? "" : fresh(routes(nodes, "layout"), "section", "-"), title: first ? "My app" : "", description: "", className: "" };
    }
    case "component":
      return {
        name: fresh(names(nodes), "Card"),
        props: [row("title", "string")],
        hasChildren: true, client: false, state: [], logic: "",
        jsx: '<section>\n  <h2>{title}</h2>\n  {children}\n</section>',
        imports: "",
      };
    case "hook":
      return {
        name: fresh(names(nodes), "useToggle"),
        params: [row("initial", "boolean", { optional: true })],
        returnType: "readonly [boolean, () => void]",
        body: "const [on, setOn] = useState<boolean>(initial ?? false);\nconst toggle = useCallback(() => setOn((v) => !v), []);\nreturn [on, toggle] as const;",
        imports: "",
      };
    case "utility":
      return {
        name: fresh(names(nodes), "formatDate"),
        params: [row("date", "Date | string")],
        returnType: "string", isAsync: false,
        body: 'return new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric" }).format(new Date(date));',
        imports: "",
      };
    case "type":
      return {
        name: fresh(names(nodes), "User"), kind: "interface", alias: "",
        fields: [row("id", "string"), row("name", "string"), row("email", "string", { optional: true })],
      };
    case "api":
      return {
        route: fresh(routes(nodes, "api"), "items", "-"),
        methods: ["GET"], bodies: {}, imports: "",
      };
  }
}

function buildStarter(): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const mk = (id: string, type: FrontendNodeType, x: number, y: number, data: FrontendNodeData): FlowNode =>
    ({ id, type, position: { x, y }, data: data as FlowNode["data"] });
  const nodes: FlowNode[] = [
    mk("s-layout", "layout", 40, 40, { name: "RootLayout", route: "", title: "My app", description: "Built with Frontend Flow", className: "" }),
    mk("s-home", "page", 40, 430, { name: "HomePage", route: "", client: false, state: [], jsx: "", imports: "" }),
    mk("s-greeting", "component", 420, 40, {
      name: "Greeting", props: [row("name", "string")], hasChildren: false, client: false, state: [], logic: "",
      jsx: "<h2>Hello, {name}</h2>", imports: "",
    }),
    mk("s-counter", "component", 420, 360, {
      name: "Counter", props: [row("step", "number", { optional: true })], hasChildren: false, client: true,
      state: [row("count", "number", { value: "0" })],
      logic: "const inc = () => setCount((c) => c + (step ?? 1));",
      jsx: "<button type=\"button\" onClick={inc}>\n  Clicked {count} times\n</button>", imports: "",
    }),
    mk("s-todo", "type", 800, 40, {
      name: "Todo", kind: "interface", alias: "",
      fields: [row("id", "string"), row("title", "string"), row("done", "boolean")],
    }),
    mk("s-fmt", "utility", 800, 470, {
      name: "formatTitle", params: [row("todo", "Todo")], returnType: "string", isAsync: false,
      body: "return todo.title.trim() || \"Untitled\";", imports: "",
    }),
    mk("s-api", "api", 420, 840, {
      route: "todos", methods: ["GET", "POST"],
      bodies: {
        GET: "const todos: Todo[] = [{ id: \"1\", title: \"  Try the flow builder \", done: false }];\nreturn NextResponse.json(todos.map((t) => ({ ...t, title: formatTitle(t) })));",
      },
      imports: "",
    }),
  ];
  const e = (s: string, t: string): FlowEdge => ({ id: `e-${s}-${t}`, source: s, target: t, type: "default" });
  const edges = [
    e("s-home", "s-greeting"), e("s-home", "s-counter"),
    e("s-fmt", "s-todo"), e("s-api", "s-todo"), e("s-api", "s-fmt"),
  ];
  return { nodes, edges };
}

export const useFrontendFlowStore = create<FrontendFlowState>((set, get) => ({
  nodes: [],
  edges: [],
  selectedNodeId: null,

  addNode: (type, position) => {
    const id = uid(type);
    const nodes = get().nodes;
    const node: FlowNode = {
      id, type, position: position ?? autoPosition(nodes),
      data: defaultData(type, nodes) as FlowNode["data"],
    };
    set((s) => ({ nodes: [...s.nodes, node] }));
    return id;
  },

  updateNode: (id, patch) =>
    set((s) => ({
      nodes: s.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } as FlowNode["data"] } : n)),
    })),

  removeNode: (id) =>
    set((s) => ({
      nodes: s.nodes.filter((n) => n.id !== id),
      edges: s.edges.filter((e) => e.source !== id && e.target !== id),
      selectedNodeId: s.selectedNodeId === id ? null : s.selectedNodeId,
    })),

  setNodes: (nodes) => set({ nodes }),
  setEdges: (edges) => set({ edges }),
  setSelectedNodeId: (id) => set({ selectedNodeId: id }),
  loadStarter: () => set({ ...buildStarter(), selectedNodeId: null }),
  clear: () => set({ nodes: [], edges: [], selectedNodeId: null }),
}));

// ── autosave (per browser) ───────────────────────────────────────────────────

const SAVE_KEY = "afb.frontend.flow.v1";

export function loadSavedFlow(): { nodes: FlowNode[]; edges: FlowEdge[] } | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { nodes?: FlowNode[]; edges?: FlowEdge[] };
    if (!Array.isArray(v.nodes) || !Array.isArray(v.edges)) return null;
    return { nodes: v.nodes, edges: v.edges };
  } catch {
    return null;
  }
}

export function saveFlow(nodes: FlowNode[], edges: FlowEdge[]) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ nodes, edges }));
  } catch {
    /* storage full or blocked: the canvas still works */
  }
}
