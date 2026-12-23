import type { Node, Edge } from "reactflow";
import type {
  SolProgramNodeData,
  SolAccountNodeData,
  SolTypeNodeData,
  SolInstructionNodeData,
  SolPdaNodeData,
  SolEventNodeData,
  SolErrorNodeData,
  SolCustomNodeData,
} from "@/types/solana";

/* ------------------------------------------------------------------ */
/* Canvas node types — deterministic Solidity building blocks.         */
/* No node in this list makes an AI call; they only hold structured    */
/* data that the compiler (lib/compiler.ts) turns into Solidity.       */
/* ------------------------------------------------------------------ */

export type FlowNodeType =
  | "contract"
  | "variable"
  | "struct"
  | "mapping"
  | "function"
  | "modifier"
  | "event"
  | "custom"
  | "note"
  | "sol-program"
  | "sol-account"
  | "sol-type"
  | "sol-instruction"
  | "sol-pda"
  | "sol-event"
  | "sol-error"
  | "sol-custom";

export type Visibility = "public" | "private" | "internal" | "external";
export type Mutability = "mutable" | "constant" | "immutable";
export type StateMutability = "nonpayable" | "view" | "pure" | "payable";

/** What kind of Solidity unit a Contract node produces. */
export type ContractKind = "contract" | "abstract" | "interface" | "library";

/**
 * How a contract's members are ordered in the generated code.
 * - "grouped": style-guide order (structs, events, state, modifiers, functions)
 * - "source":  the order the member nodes were created / imported in
 */
export type MemberOrder = "grouped" | "source";

/** receive() / fallback() are functions with no name, so they get their own kind. */
export type FunctionSpecial = "receive" | "fallback";

/**
 * Where a Custom code node is emitted:
 * - "header": right after the pragma (imports, extra pragmas)
 * - "file":   top level, before the contracts (enums, errors, free functions…)
 * - "member": inside a contract body (needs a contract → custom connection)
 */
export type CustomScope = "header" | "file" | "member";

export interface ParamRow {
  id: string;
  name: string;
  type: string;
}

export interface StructFieldRow {
  id: string;
  name: string;
  type: string;
}

export interface EventParamRow {
  id: string;
  name: string;
  type: string;
  indexed: boolean;
}

export interface ContractNodeData {
  label: string;
  name: string;
  license: string;
  pragma: string;
  /** Comma-separated parent contracts, e.g. "ERC20, Ownable" */
  inherits: string;
  /**
   * Base constructor calls for inherited parents that need constructor args,
   * inserted verbatim into the constructor signature line, e.g.
   * `ERC20("MyToken", "MTK") Ownable(msg.sender)`. Only applies if a
   * constructor Function node is present.
   */
  baseConstructorCalls: string;
  /** Defaults to "contract". Abstract contracts, interfaces and libraries can't be deployed. */
  kind?: ContractKind;
  /** Defaults to "grouped". Imported contracts use "source" to keep the original order. */
  memberOrder?: MemberOrder;
  /** Comment emitted above the declaration (NatSpec etc.). */
  docs?: string;
}

export interface VariableNodeData {
  label: string;
  name: string;
  varType: string;
  visibility: Visibility;
  mutability: Mutability;
  initialValue: string;
  docs?: string;
}

export interface StructNodeData {
  label: string;
  name: string;
  fields: StructFieldRow[];
  docs?: string;
}

export interface MappingNodeData {
  label: string;
  name: string;
  keyType: string;
  valueType: string;
  visibility: Visibility;
  docs?: string;
}

export interface FunctionNodeData {
  label: string;
  name: string;
  isConstructor: boolean;
  visibility: Visibility;
  stateMutability: StateMutability;
  params: ParamRow[];
  returns: ParamRow[];
  body: string;
  /**
   * Comma-separated modifier names applied verbatim, e.g. "onlyOwner".
   * Use this for inherited/built-in modifiers that don't need their own
   * Modifier node. Connected Modifier nodes are applied in addition to these.
   */
  extraModifiers: string;
  /** Set for receive() / fallback(); `name` is ignored for these. */
  special?: FunctionSpecial;
  /** Declaration only (ends with `;`) — for interface and abstract-contract functions. */
  noBody?: boolean;
  docs?: string;
}

export interface ModifierNodeData {
  label: string;
  name: string;
  params: ParamRow[];
  body: string;
  /** Extra keywords after the parameter list, e.g. "virtual" or "override". */
  attributes?: string;
  docs?: string;
}

export interface EventNodeData {
  label: string;
  name: string;
  params: EventParamRow[];
  docs?: string;
}

/**
 * Raw Solidity carried through verbatim. The importer uses it for anything
 * the structured nodes can't express (enums, custom errors, `using … for`,
 * interfaces written as free text, assembly helpers…), and it is also handy
 * for hand-written snippets.
 */
export interface CustomNodeData {
  label: string;
  code: string;
  scope: CustomScope;
}

export interface NoteNodeData {
  label: string;
  text: string;
}

export type FlowNodeData =
  | SolProgramNodeData
  | SolAccountNodeData
  | SolTypeNodeData
  | SolInstructionNodeData
  | SolPdaNodeData
  | SolEventNodeData
  | SolErrorNodeData
  | SolCustomNodeData
  | ContractNodeData
  | VariableNodeData
  | StructNodeData
  | MappingNodeData
  | FunctionNodeData
  | ModifierNodeData
  | EventNodeData
  | CustomNodeData
  | NoteNodeData;

export type FlowNode = Node<FlowNodeData, FlowNodeType>;
export type FlowEdge = Edge;

/* ------------------------------------------------------------------ */
/* Compiler                                                            */
/* ------------------------------------------------------------------ */

export interface CompiledContractInfo {
  name: string;
  kind: ContractKind;
  /** Only plain `contract`s can be deployed. */
  deployable: boolean;
}

export interface CompileResult {
  code: string;
  /** The contract that Compile / Deploy / ZIP export act on. */
  contractName: string;
  errors: string[];
  warnings: string[];
  /** Every contract-like unit in the output, in emission order. */
  contracts: CompiledContractInfo[];
  /** False when nothing in the output is a deployable contract. */
  canDeploy: boolean;
}

/* ------------------------------------------------------------------ */
/* AI Assistant — separate surface from the canvas. Chats with Claude  */
/* and may propose graph edits ("ops") that the canvas applies.        */
/* ------------------------------------------------------------------ */

export interface AssistantMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  ops?: CanvasOp[];
  isError?: boolean;
}

export type CanvasOp =
  | {
      op: "add_node";
      tempId: string;
      nodeType: FlowNodeType;
      data: Record<string, unknown>;
      /** id (or tempId from this same batch) of a node to link from, e.g. contract -> function */
      parentId?: string;
    }
  | { op: "add_edge"; source: string; target: string }
  | { op: "update_node"; id: string; data: Record<string, unknown> }
  | { op: "remove_node"; id: string };

export interface GraphSummaryNode {
  id: string;
  type: FlowNodeType;
  name?: string;
}

export interface GraphSummaryEdge {
  source: string;
  target: string;
}

export interface AssistantRequest {
  messages: { role: "user" | "assistant"; content: string }[];
  graph: {
    nodes: GraphSummaryNode[];
    edges: GraphSummaryEdge[];
  };
}

export interface AssistantResponse {
  reply: string;
  ops: CanvasOp[];
}

/* ------------------------------------------------------------------ */
/* Code panel actions — explicit AI utility actions on the compiled    */
/* output, distinct from both the canvas and the assistant chat.       */
/* ------------------------------------------------------------------ */

export type AuditSeverity = "critical" | "high" | "medium" | "low" | "info";

export interface AuditFinding {
  id: string;
  severity: AuditSeverity;
  title: string;
  description: string;
  line?: number;
  recommendation: string;
}

export interface GasFinding {
  id: string;
  title: string;
  description: string;
  estimatedSavings?: string;
}

export interface AuditRequest {
  code: string;
}

export interface AuditResponse {
  score: number;
  summary: string;
  findings: AuditFinding[];
  gasFindings: GasFinding[];
}

export interface CompileRequest {
  code: string;
  contractName: string;
}

export interface AbiParam {
  name: string;
  type: string;
  internalType?: string;
}

export interface AbiItem {
  type: string;
  name?: string;
  inputs?: AbiParam[];
  outputs?: AbiParam[];
  stateMutability?: string;
}

export interface CompileDetail {
  sizes: { name: string; deployed: number; init: number }[];
  gas: { creation: { codeDepositCost?: string; executionCost?: string; totalCost?: string } | null; external: Record<string, string> };
  methodIds: Record<string, string>;
  optimizer: { enabled: boolean; runs: number; evmVersion: string };
}

export interface CompileResponse {
  abi: AbiItem[];
  bytecode: `0x${string}`;
  warnings: string[];
  /** Only when the request asked for `detail`. */
  detail?: CompileDetail;
}

export type DeployNetwork = "fuji" | "avalanche-mainnet" | (string & {});

/** Details of a user-added Avalanche L1, sent so the generated script can target it. */
export interface CustomDeployNetwork {
  name: string;
  chainId: number;
  rpcUrl: string;
  symbol: string;
  explorerUrl?: string;
}

export interface DeployPreviewRequest {
  code: string;
  contractName: string;
  network: DeployNetwork;
  /** Required when `network` is not one of the built-in networks. */
  customNetwork?: CustomDeployNetwork;
  constructorArgs?: string;
}

export interface DeployPreviewResponse {
  deployScript: string;
  abiPreview: string;
  notes: string[];
}
