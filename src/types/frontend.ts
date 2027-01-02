import type { Node, Edge } from "reactflow";

// ─── node data shapes ────────────────────────────────────────────────────────

/** One typed row: a prop, a parameter, a field or a state variable. */
export interface Row {
  id: string;
  name: string;
  type: string;
  /** Props / fields / params: generated as `name?: type`. */
  optional?: boolean;
  /** State: the initial value expression. Enum: the member value. */
  value?: string;
}

export interface PageNodeData {
  /** Extra import lines, one per line. */
  imports: string;
  name: string;
  /** App Router path, e.g. "" (home), "about", "blog/[slug]", "(marketing)/pricing". */
  route: string;
  client: boolean;
  state: Row[];
  /** JSX returned by the page. Empty: the connected components are rendered for you. */
  jsx: string;
}

export interface LayoutNodeData {
  name: string;
  /** "" is the root layout (it renders <html> and <body>). */
  route: string;
  title: string;
  description: string;
  /** className on <body> (root) or the wrapping <div> (nested). */
  className: string;
}

export interface ComponentNodeData {
  /** Extra import lines, one per line. */
  imports: string;
  name: string;
  props: Row[];
  hasChildren: boolean;
  client: boolean;
  state: Row[];
  /** Statements placed before the return (handlers, derived values…). */
  logic: string;
  /** JSX returned by the component. Empty: children and connected components are rendered. */
  jsx: string;
}

export interface HookNodeData {
  /** Extra import lines, one per line. */
  imports: string;
  name: string;
  params: Row[];
  /** Empty: inferred by TypeScript. */
  returnType: string;
  body: string;
}

export interface UtilityNodeData {
  /** Extra import lines, one per line. */
  imports: string;
  name: string;
  params: Row[];
  returnType: string;
  isAsync: boolean;
  body: string;
}

export type TypeKind = "interface" | "type" | "enum";

export interface TypeNodeData {
  name: string;
  kind: TypeKind;
  /** interface: fields; enum: members (type ignored, value optional). */
  fields: Row[];
  /** kind "type": the right-hand side, e.g. `"a" | "b"`. */
  alias: string;
}

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export interface ApiNodeData {
  /** Extra import lines, one per line. */
  imports: string;
  /** Path under app/api, e.g. "users", "users/[id]". */
  route: string;
  methods: HttpMethod[];
  /** Handler statements per method. */
  bodies: Partial<Record<HttpMethod, string>>;
}

export type FrontendNodeType =
  | "page" | "layout" | "component" | "hook" | "utility" | "type" | "api";

export type FrontendNodeData =
  | PageNodeData
  | LayoutNodeData
  | ComponentNodeData
  | HookNodeData
  | UtilityNodeData
  | TypeNodeData
  | ApiNodeData;

export type FlowNode = Node<FrontendNodeData & Record<string, unknown>> & {
  type: FrontendNodeType;
};
export type FlowEdge = Edge;

// ─── store ───────────────────────────────────────────────────────────────────

export interface FrontendFlowState {
  nodes: FlowNode[];
  edges: FlowEdge[];
  selectedNodeId: string | null;

  addNode: (type: FrontendNodeType, position?: { x: number; y: number }) => string;
  updateNode: (id: string, patch: Partial<FrontendNodeData>) => void;
  removeNode: (id: string) => void;
  setNodes: (nodes: FlowNode[]) => void;
  setEdges: (edges: FlowEdge[]) => void;
  setSelectedNodeId: (id: string | null) => void;
  loadStarter: () => void;
  clear: () => void;
}

// ─── compiler output ─────────────────────────────────────────────────────────

export interface Diagnostics {
  errors: string[];
  warnings: string[];
}

export interface CompiledFrontend {
  files: Record<string, string>;      // path → content
  /** file path → id of the node that produced it */
  fileNode: Record<string, string>;
  errors: string[];
  warnings: string[];
  /** Per node id. */
  byNode: Record<string, Diagnostics>;
}

// ─── github push ─────────────────────────────────────────────────────────────

export interface PushToGitHubInput {
  token: string;
  owner: string;
  repo: string;
  branch: string;
  files: Record<string, string>;
  commitMessage: string;
  /** Files that must not overwrite what the repo already has (package.json is merged). */
  scaffold?: Record<string, string>;
}
