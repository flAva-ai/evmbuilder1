import { create } from "zustand";
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type EdgeChange,
  type NodeChange,
} from "reactflow";
import type {
  CanvasOp,
  ContractNodeData,
  CustomNodeData,
  EventNodeData,
  FlowEdge,
  FlowNode,
  FlowNodeData,
  FlowNodeType,
  FunctionNodeData,
  MappingNodeData,
  ModifierNodeData,
  NoteNodeData,
  StructNodeData,
  VariableNodeData,
} from "@/types/flow";
import { TEMPLATES, autoLayout, heightOf } from "@/lib/templates";
import { SOLANA_TEMPLATES } from "@/lib/solana/templates";
import { defaultSolData, isSolType } from "@/lib/solana/defaults";

let idCounter = 0;
function nextId(prefix: string) {
  idCounter += 1;
  return `${prefix}-${Date.now()}-${idCounter}`;
}
function rowId() {
  idCounter += 1;
  return `row-${idCounter}`;
}

export function defaultDataFor(type: FlowNodeType): FlowNodeData {
  if (isSolType(type)) return defaultSolData(type)!;
  switch (type) {
    case "contract":
      return {
        label: "Contract",
        name: "MyContract",
        license: "MIT",
        pragma: "^0.8.24",
        inherits: "",
        baseConstructorCalls: "",
      } satisfies ContractNodeData;
    case "variable":
      return {
        label: "Variable",
        name: "myVariable",
        varType: "uint256",
        visibility: "public",
        mutability: "mutable",
        initialValue: "",
      } satisfies VariableNodeData;
    case "struct":
      return {
        label: "Struct",
        name: "MyStruct",
        fields: [{ id: rowId(), name: "value", type: "uint256" }],
      } satisfies StructNodeData;
    case "mapping":
      return {
        label: "Mapping",
        name: "balances",
        keyType: "address",
        valueType: "uint256",
        visibility: "public",
      } satisfies MappingNodeData;
    case "function":
      return {
        label: "Function",
        name: "myFunction",
        isConstructor: false,
        visibility: "public",
        stateMutability: "nonpayable",
        params: [],
        returns: [],
        body: "// TODO: implement",
        extraModifiers: "",
      } satisfies FunctionNodeData;
    case "modifier":
      return {
        label: "Modifier",
        name: "onlyValid",
        params: [],
        body: "require(true, \"condition\");\n_;",
      } satisfies ModifierNodeData;
    case "event":
      return {
        label: "Event",
        name: "MyEvent",
        params: [],
      } satisfies EventNodeData;
    case "custom":
      return {
        label: "Custom code",
        code: "// Any Solidity the other nodes can't express,\n// e.g. an enum or a custom error:\nenum Status { Active, Paused }",
        scope: "member",
      } satisfies CustomNodeData;
    case "note":
    default:
      return { label: "Note", text: "Add notes about this flow…" } satisfies NoteNodeData;
  }
}

interface FlowState {
  nodes: FlowNode[];
  edges: FlowEdge[];
  selectedNodeId: string | null;
  /** Contract that Compile / Deploy / ZIP act on; null = automatic. */
  deployTarget: string | null;
  /** Name of the flow: shown in the top bar and used for saves and file exports. */
  flowTitle: string;
  setFlowTitle: (title: string) => void;
  /** Replaces the whole canvas with a saved or imported flow and tidies the layout once nodes are measured. */
  loadFlow: (flow: { title: string; nodes: FlowNode[]; edges: FlowEdge[]; deployTarget: string | null }, opts?: { relayout?: boolean }) => void;

  onNodesChange: (changes: NodeChange[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (connection: Connection) => void;

  addNode: (type: FlowNodeType, position: { x: number; y: number }) => string;
  addNodeAuto: (type: FlowNodeType) => string;
  updateNodeData: <T>(id: string, data: Partial<T>) => void;
  removeNode: (id: string) => void;
  /** Drops every edge pointing at a node (e.g. a Custom node leaving member scope). */
  disconnectIncoming: (id: string) => void;
  setSelectedNodeId: (id: string | null) => void;
  setDeployTarget: (name: string | null) => void;

  /**
   * Puts imported nodes on the canvas, either replacing it or below what is there.
   * Returns the ids of the nodes that were added.
   */
  importFlow: (flow: { nodes: FlowNode[]; edges: FlowEdge[] }, mode: "replace" | "append") => string[];
  /** Re-runs the automatic layout (for just these nodes, if ids are given) using their real rendered sizes. */
  relayoutNodes: (ids?: string[]) => void;
  /**
   * Waits for React Flow to measure the given nodes, then lays them out again with
   * the measured sizes, so the result doesn't depend on font metrics or browser.
   * Does nothing if the canvas isn't on screen.
   */
  settleLayout: (ids?: string[]) => Promise<void>;

  loadTemplate: (templateKey: string) => void;
  loadSolanaTemplate: (templateKey: string) => void;
  applyAssistantOps: (ops: CanvasOp[]) => void;
}

function nextPosition(
  nodes: FlowNode[],
  parentId: string | undefined,
  indexInBatch: number
) {
  if (parentId) {
    const parent = nodes.find((n) => n.id === parentId);
    if (parent) {
      const siblingCount = nodes.filter(
        (n) => n.position.x > parent.position.x + 200 &&
          Math.abs(n.position.y - parent.position.y) < 2000
      ).length;
      return {
        x: parent.position.x + 340,
        y: parent.position.y + (siblingCount + indexInBatch) * 140,
      };
    }
  }
  const count = nodes.length + indexInBatch;
  return { x: 80 + (count % 4) * 300, y: 80 + Math.floor(count / 4) * 180 };
}

export const useFlowStore = create<FlowState>((set, get) => ({
  nodes: [],
  edges: [],
  selectedNodeId: null,
  deployTarget: null,
  flowTitle: "Untitled flow",
  setFlowTitle: (title) => set({ flowTitle: title.trim().slice(0, 120) || "Untitled flow" }),
  loadFlow: (flow, opts) => {
    set({
      nodes: flow.nodes,
      edges: flow.edges,
      flowTitle: flow.title,
      deployTarget: flow.deployTarget,
      selectedNodeId: null,
    });
    if (opts?.relayout) void get().settleLayout(flow.nodes.map((n) => n.id));
  },

  onNodesChange: (changes) => {
    set({ nodes: applyNodeChanges(changes, get().nodes) as FlowNode[] });
  },
  onEdgesChange: (changes) => {
    set({ edges: applyEdgeChanges(changes, get().edges) });
  },
  onConnect: (connection) => {
    const { source, target } = connection;
    if (!source || !target) return;
    const nodes = get().nodes;
    const sourceNode = nodes.find((n) => n.id === source);
    const targetNode = nodes.find((n) => n.id === target);
    if (!sourceNode || !targetNode) return;

    const s = sourceNode.type as FlowNodeType;
    const t = targetNode.type as FlowNodeType;

    // Define valid connection pairs [source → target]
    const VALID: Array<[FlowNodeType, FlowNodeType]> = [
      ["contract", "variable"],
      ["contract", "struct"],
      ["contract", "mapping"],
      ["contract", "function"],
      ["contract", "modifier"],
      ["contract", "event"],
      ["contract", "custom"],
      ["modifier", "function"],
      ["sol-program", "sol-instruction"],
      ["sol-program", "sol-account"],
      ["sol-program", "sol-type"],
      ["sol-program", "sol-event"],
      ["sol-program", "sol-error"],
      ["sol-program", "sol-custom"],
      ["sol-account", "sol-pda"],
    ];

    const isValid = VALID.some(([vs, vt]) => vs === s && vt === t);
    if (!isValid) return; // silently reject invalid connections

    // Prevent duplicate variable names connected to same contract
    if (t === "variable" || t === "mapping" || t === "struct") {
      const newName = (targetNode.data as { name?: string }).name ?? "";
      const existingMembers = get().edges
        .filter((e) => e.source === source)
        .map((e) => nodes.find((n) => n.id === e.target))
        .filter((n) => n?.type === t);
      const hasDuplicate = existingMembers.some(
        (n) => (n?.data as { name?: string }).name === newName
      );
      if (hasDuplicate && newName) return; // reject duplicate name
    }

    // Prevent self-loops and duplicate edges
    if (source === target) return;
    const alreadyConnected = get().edges.some(
      (e) => e.source === source && e.target === target
    );
    if (alreadyConnected) return;

    const isDashed = s === "modifier" && t === "function";
    set({
      edges: addEdge(
        {
          ...connection,
          style: { strokeWidth: 2, ...(isDashed ? { strokeDasharray: "5 3" } : {}) },
          animated: isDashed,
        },
        get().edges
      ),
      // Wiring a Custom node into a contract makes it a member of that contract.
      nodes:
        t === "custom" && (targetNode.data as CustomNodeData).scope !== "member"
          ? nodes.map((n) =>
              n.id === target ? { ...n, data: { ...n.data, scope: "member" } as FlowNodeData } : n
            )
          : nodes,
    });
  },

  addNode: (type, position) => {
    const id = nextId(type);
    const node: FlowNode = { id, type, position, data: defaultDataFor(type) };
    set({ nodes: [...get().nodes, node] });
    return id;
  },

  addNodeAuto: (type) => {
    const nodes = get().nodes;
    const position = nextPosition(nodes, undefined, 0);
    const id = nextId(type);
    const node: FlowNode = { id, type, position, data: defaultDataFor(type) };
    set({ nodes: [...nodes, node] });
    return id;
  },

  updateNodeData: (id, data) => {
    set({
      nodes: get().nodes.map((n) =>
        n.id === id ? { ...n, data: { ...n.data, ...data } } : n
      ),
    });
  },

  removeNode: (id) => {
    set({
      nodes: get().nodes.filter((n) => n.id !== id),
      edges: get().edges.filter((e) => e.source !== id && e.target !== id),
    });
  },

  disconnectIncoming: (id) => {
    set({ edges: get().edges.filter((e) => e.target !== id) });
  },

  setSelectedNodeId: (id) => set({ selectedNodeId: id }),

  setDeployTarget: (name) => set({ deployTarget: name }),

  importFlow: ({ nodes, edges }, mode) => {
    const importedIds = nodes.map((n) => n.id);
    if (mode === "replace") {
      set({ nodes, edges, selectedNodeId: null, deployTarget: null });
      return importedIds;
    }
    // Append: drop the imported group below whatever is already on the canvas.
    const existing = get().nodes;
    const bottom = existing.length
      ? Math.max(...existing.map((n) => n.position.y + heightOf(n))) + 120
      : 0;
    const top = nodes.length ? Math.min(...nodes.map((n) => n.position.y)) : 0;
    const dy = existing.length ? bottom - top : 0;
    set({
      nodes: [
        ...existing,
        ...nodes.map((n) => ({ ...n, position: { x: n.position.x, y: n.position.y + dy } })),
      ],
      edges: [...get().edges, ...edges],
      selectedNodeId: null,
    });
    return importedIds;
  },

  relayoutNodes: (ids) => {
    const { nodes, edges } = get();
    const wanted = ids ? new Set(ids) : null;
    const group = wanted ? nodes.filter((n) => wanted.has(n.id)) : nodes;
    if (group.length === 0) return;
    const rest = wanted ? nodes.filter((n) => !wanted.has(n.id)) : [];
    const groupIds = new Set(group.map((n) => n.id));
    const laid = autoLayout(
      group,
      edges.filter((e) => groupIds.has(e.source) && groupIds.has(e.target))
    );
    // When only part of the canvas is re-laid out, keep it below everything else.
    let dy = 0;
    if (rest.length) {
      const bottom = Math.max(...rest.map((n) => n.position.y + heightOf(n))) + 120;
      const top = Math.min(...laid.map((n) => n.position.y));
      dy = bottom - top;
    }
    const next = new Map(laid.map((n) => [n.id, { x: n.position.x, y: n.position.y + dy }]));
    set({
      nodes: nodes.map((n) => (next.has(n.id) ? { ...n, position: next.get(n.id)! } : n)),
    });
  },

  settleLayout: async (ids) => {
    const wanted = ids ? new Set(ids) : null;
    const measured = () => {
      const group = get().nodes.filter((n) => !wanted || wanted.has(n.id));
      return group.length > 0 && group.every((n) => typeof n.height === "number" && n.height > 0);
    };
    for (let i = 0; i < 50 && !measured(); i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    if (measured()) get().relayoutNodes(ids);
  },

  loadTemplate: (templateKey) => {
    const template = TEMPLATES.find((t) => t.key === templateKey);
    if (!template) return;
    const { nodes, edges } = template.build();
    const laidOut = autoLayout(nodes, edges);
    set({ nodes: laidOut, edges, deployTarget: null });
    void get().settleLayout(laidOut.map((n) => n.id));
  },

  loadSolanaTemplate: (templateKey) => {
    const template = SOLANA_TEMPLATES.find((t) => t.key === templateKey);
    if (!template) return;
    const { nodes, edges } = template.build();
    const laidOut = autoLayout(nodes, edges);
    set({ nodes: laidOut, edges, deployTarget: null });
    void get().settleLayout(laidOut.map((n) => n.id));
  },

  /** Applies a batch of ops proposed by the AI Assistant panel to the canvas. */
  applyAssistantOps: (ops) => {
    const idMap = new Map<string, string>();
    let nodes = [...get().nodes];
    let edges = [...get().edges];
    let batchIndex = 0;

    const resolve = (ref: string) => idMap.get(ref) ?? ref;

    for (const rawOp of ops) {
      switch (rawOp.op) {
        case "add_node": {
          const realId = nextId(rawOp.nodeType);
          idMap.set(rawOp.tempId, realId);
          const parentReal = rawOp.parentId ? resolve(rawOp.parentId) : undefined;
          const position = nextPosition(nodes, parentReal, batchIndex);
          batchIndex += 1;

          const node: FlowNode = {
            id: realId,
            type: rawOp.nodeType,
            position,
            data: {
              ...defaultDataFor(rawOp.nodeType),
              ...rawOp.data,
            } as FlowNodeData,
          };
          nodes = [...nodes, node];

          if (parentReal && nodes.some((n) => n.id === parentReal)) {
            edges = [
              ...edges,
              {
                id: nextId("edge"),
                source: parentReal,
                target: realId,
                style: { strokeWidth: 2 },
              },
            ];
          }
          break;
        }
        case "add_edge": {
          const source = resolve(rawOp.source);
          const target = resolve(rawOp.target);
          if (
            nodes.some((n) => n.id === source) &&
            nodes.some((n) => n.id === target)
          ) {
            edges = [
              ...edges,
              { id: nextId("edge"), source, target, style: { strokeWidth: 2 } },
            ];
          }
          break;
        }
        case "update_node": {
          const id = resolve(rawOp.id);
          nodes = nodes.map((n) =>
            n.id === id ? { ...n, data: { ...n.data, ...rawOp.data } } : n
          );
          break;
        }
        case "remove_node": {
          const id = resolve(rawOp.id);
          nodes = nodes.filter((n) => n.id !== id);
          edges = edges.filter((e) => e.source !== id && e.target !== id);
          break;
        }
      }
    }

    set({ nodes, edges });
  },
}));
