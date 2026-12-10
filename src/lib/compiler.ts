import type {
  CompiledContractInfo,
  CompileResult,
  ContractKind,
  ContractNodeData,
  CustomNodeData,
  CustomScope,
  EventNodeData,
  FlowEdge,
  FlowNode,
  FunctionNodeData,
  MappingNodeData,
  ModifierNodeData,
  StructNodeData,
  VariableNodeData,
} from "@/types/flow";

/* ------------------------------------------------------------------ */
/* OpenZeppelin v5 symbol → import path                                */
/*                                                                     */
/* The compiler adds an import for any of these names it sees used in  */
/* the generated code (unless the name is declared locally, or the     */
/* source manages its own imports). Paths are relative to              */
/* "@openzeppelin/contracts/" and checked against node_modules by the  */
/* verification harness.                                               */
/* ------------------------------------------------------------------ */

const OZ_ROOT = "@openzeppelin/contracts/";

const OZ_PATHS: Record<string, string> = {
  // tokens
  ERC20: "token/ERC20/ERC20.sol",
  IERC20: "token/ERC20/IERC20.sol",
  IERC20Metadata: "token/ERC20/extensions/IERC20Metadata.sol",
  IERC20Permit: "token/ERC20/extensions/IERC20Permit.sol",
  ERC20Burnable: "token/ERC20/extensions/ERC20Burnable.sol",
  ERC20Capped: "token/ERC20/extensions/ERC20Capped.sol",
  ERC20Pausable: "token/ERC20/extensions/ERC20Pausable.sol",
  ERC20Permit: "token/ERC20/extensions/ERC20Permit.sol",
  ERC20Votes: "token/ERC20/extensions/ERC20Votes.sol",
  ERC20FlashMint: "token/ERC20/extensions/ERC20FlashMint.sol",
  ERC4626: "token/ERC20/extensions/ERC4626.sol",
  SafeERC20: "token/ERC20/utils/SafeERC20.sol",
  ERC721: "token/ERC721/ERC721.sol",
  IERC721: "token/ERC721/IERC721.sol",
  IERC721Receiver: "token/ERC721/IERC721Receiver.sol",
  ERC721Holder: "token/ERC721/utils/ERC721Holder.sol",
  ERC721Burnable: "token/ERC721/extensions/ERC721Burnable.sol",
  ERC721Enumerable: "token/ERC721/extensions/ERC721Enumerable.sol",
  ERC721Pausable: "token/ERC721/extensions/ERC721Pausable.sol",
  ERC721URIStorage: "token/ERC721/extensions/ERC721URIStorage.sol",
  ERC721Royalty: "token/ERC721/extensions/ERC721Royalty.sol",
  ERC721Votes: "token/ERC721/extensions/ERC721Votes.sol",
  ERC1155: "token/ERC1155/ERC1155.sol",
  IERC1155: "token/ERC1155/IERC1155.sol",
  IERC1155Receiver: "token/ERC1155/IERC1155Receiver.sol",
  ERC1155Holder: "token/ERC1155/utils/ERC1155Holder.sol",
  ERC1155Burnable: "token/ERC1155/extensions/ERC1155Burnable.sol",
  ERC1155Pausable: "token/ERC1155/extensions/ERC1155Pausable.sol",
  ERC1155Supply: "token/ERC1155/extensions/ERC1155Supply.sol",
  ERC1155URIStorage: "token/ERC1155/extensions/ERC1155URIStorage.sol",
  ERC2981: "token/common/ERC2981.sol",
  // access
  Ownable: "access/Ownable.sol",
  Ownable2Step: "access/Ownable2Step.sol",
  AccessControl: "access/AccessControl.sol",
  AccessControlEnumerable: "access/extensions/AccessControlEnumerable.sol",
  IAccessControl: "access/IAccessControl.sol",
  // utils (ReentrancyGuard and Pausable moved here from security/ in v5)
  ReentrancyGuard: "utils/ReentrancyGuard.sol",
  Pausable: "utils/Pausable.sol",
  Address: "utils/Address.sol",
  Strings: "utils/Strings.sol",
  Context: "utils/Context.sol",
  Multicall: "utils/Multicall.sol",
  Nonces: "utils/Nonces.sol",
  Create2: "utils/Create2.sol",
  ERC165: "utils/introspection/ERC165.sol",
  IERC165: "utils/introspection/IERC165.sol",
  Math: "utils/math/Math.sol",
  SafeCast: "utils/math/SafeCast.sol",
  SignedMath: "utils/math/SignedMath.sol",
  ECDSA: "utils/cryptography/ECDSA.sol",
  MessageHashUtils: "utils/cryptography/MessageHashUtils.sol",
  MerkleProof: "utils/cryptography/MerkleProof.sol",
  EnumerableSet: "utils/structs/EnumerableSet.sol",
  EnumerableMap: "utils/structs/EnumerableMap.sol",
  BitMaps: "utils/structs/BitMaps.sol",
  Checkpoints: "utils/structs/Checkpoints.sol",
  // misc
  Clones: "proxy/Clones.sol",
  VestingWallet: "finance/VestingWallet.sol",
  TimelockController: "governance/TimelockController.sol",
};

export const OZ_SYMBOLS: Record<string, string> = Object.fromEntries(
  Object.entries(OZ_PATHS).map(([symbol, rel]) => [symbol, `${OZ_ROOT}${rel}`])
);

/* ------------------------------------------------------------------ */
/* Small text helpers (shared with the importer)                       */
/* ------------------------------------------------------------------ */

/**
 * Splits on `sep` only at bracket depth 0 and outside string literals, so
 * `override(ERC20, ERC20Pausable), onlyRole(A, B)` stays two items.
 */
export function splitTopLevel(input: string, sep = ","): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = "";
  let quote: string | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      current += ch;
      if (ch === "\\") {
        current += input[i + 1] ?? "";
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);

    if (ch === sep && depth === 0) {
      out.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  out.push(current.trim());
  return out.filter(Boolean);
}

/** `Ownable(msg.sender)` → `Ownable`; `Lib.Base(1)` → `Lib.Base`. */
export function parentName(spec: string): string {
  const paren = spec.indexOf("(");
  return (paren === -1 ? spec : spec.slice(0, paren)).trim();
}

/** Blanks out comments and string literals so identifier scans don't trip on them. */
export function stripCommentsAndStrings(code: string): string {
  return code.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g,
    " "
  );
}

function indent(text: string, spaces = 8) {
  const pad = " ".repeat(spaces);
  return text
    .split("\n")
    .map((line) => (line.trim() ? pad + line : ""))
    .join("\n");
}

/** Removes the common leading whitespace of a block. */
function dedent(text: string): string {
  const lines = text.replace(/\t/g, "    ").split("\n");
  const widths = lines
    .filter((l) => l.trim())
    .map((l) => l.length - l.trimStart().length);
  const min = widths.length ? Math.min(...widths) : 0;
  return lines.map((l) => l.slice(Math.min(min, l.length - l.trimStart().length))).join("\n");
}

/**
 * Turns a node's `docs` into comment lines above a declaration.
 * Text that already starts with `//` or `/*` (as the importer stores it) is
 * kept as written; anything else is wrapped as `///` NatSpec.
 */
function emitDocs(docs: string | undefined, pad: number): string {
  const text = (docs ?? "").replace(/\s+$/, "");
  if (!text.trim()) return "";
  const p = " ".repeat(pad);
  const verbatim = /^\s*(\/\/|\/\*)/.test(text);
  const lines = text.split("\n").map((l) => l.trim());
  const out = verbatim
    ? lines.map((t) => (t.startsWith("*") ? `${p} ${t}` : `${p}${t}`))
    : lines.map((t) => `${p}/// ${t}`.trimEnd());
  return out.join("\n") + "\n";
}

function needsMemoryLocation(type: string, structNames: Set<string>) {
  const t = type.trim();
  if (/\b(memory|calldata|storage)\b/.test(t)) return false;
  if (t === "string" || t === "bytes" || t.endsWith("]")) return true;
  return structNames.has(t);
}

function paramsToSig(params: { name: string; type: string }[], structNames: Set<string>) {
  return params
    .filter((p) => p.type?.trim())
    .map((p) => {
      const type = p.type.trim();
      const location = needsMemoryLocation(type, structNames) ? " memory" : "";
      return `${type}${location}${p.name ? ` ${p.name}` : ""}`;
    })
    .join(", ");
}

/* ------------------------------------------------------------------ */
/* Graph helpers                                                       */
/* ------------------------------------------------------------------ */

function nameOf(node: FlowNode): string {
  return ((node.data as { name?: string }).name ?? "").trim();
}

function scopeOf(node: FlowNode): CustomScope {
  return (node.data as CustomNodeData).scope ?? "member";
}

/** Nodes a parent points at, in canvas (node array) order. */
function childrenOf(parentId: string, nodes: FlowNode[], edges: FlowEdge[]) {
  const childIds = new Set(edges.filter((e) => e.source === parentId).map((e) => e.target));
  return nodes.filter((n) => childIds.has(n.id));
}

/** Modifier nodes wired into a function, in the order their edges were made. */
function modifiersAppliedTo(functionId: string, nodes: FlowNode[], edges: FlowEdge[]) {
  const applied: FlowNode[] = [];
  for (const edge of edges) {
    if (edge.target !== functionId) continue;
    const source = nodes.find((n) => n.id === edge.source);
    if (source?.type === "modifier" && !applied.includes(source)) applied.push(source);
  }
  return applied;
}

/** Base contracts before derived ones — Solidity requires it. */
function orderContracts(contractNodes: FlowNode[], errors: string[]): FlowNode[] {
  const byName = new Map<string, FlowNode>();
  for (const node of contractNodes) {
    const name = nameOf(node);
    if (!name) continue;
    if (byName.has(name)) errors.push(`Two contracts are both named "${name}".`);
    else byName.set(name, node);
  }

  const ordered: FlowNode[] = [];
  const state = new Map<string, "visiting" | "done">();

  const visit = (node: FlowNode) => {
    const status = state.get(node.id);
    if (status === "done") return;
    if (status === "visiting") {
      errors.push(`Circular inheritance involving "${nameOf(node)}".`);
      return;
    }
    state.set(node.id, "visiting");
    const inherits = (node.data as ContractNodeData).inherits || "";
    for (const spec of splitTopLevel(inherits)) {
      const parent = byName.get(parentName(spec));
      if (parent && parent.id !== node.id) visit(parent);
    }
    state.set(node.id, "done");
    ordered.push(node);
  };

  contractNodes.forEach(visit);
  return ordered;
}

/* ------------------------------------------------------------------ */
/* One contract                                                        */
/* ------------------------------------------------------------------ */

interface CompiledContract {
  block: string;
  info: CompiledContractInfo;
  parents: string[];
  errors: string[];
  warnings: string[];
}

interface MemberText {
  type: string;
  text: string;
  /** Short single-line declarations that sit together without blank lines. */
  compact: boolean;
  hasDocs: boolean;
}

function compileContract(
  contractNode: FlowNode,
  nodes: FlowNode[],
  edges: FlowEdge[],
  structNames: Set<string>
): CompiledContract {
  const errors: string[] = [];
  const warnings: string[] = [];

  const contractData = contractNode.data as ContractNodeData;
  const name = contractData.name?.trim() || "MyContract";
  const kind: ContractKind = contractData.kind ?? "contract";
  const isInterface = kind === "interface";

  const members = childrenOf(contractNode.id, nodes, edges);
  const structs = members.filter((n) => n.type === "struct");
  const mappings = members.filter((n) => n.type === "mapping");
  const variables = members.filter((n) => n.type === "variable");
  const functions = members.filter((n) => n.type === "function");
  const customs = members.filter((n) => n.type === "custom");

  // ── conflict detection ────────────────────────────────────────────────────
  const seen = new Set<string>();
  for (const member of [...variables, ...mappings, ...structs]) {
    const memberName = nameOf(member);
    if (memberName && seen.has(memberName)) {
      errors.push(`Duplicate member name "${memberName}" in contract ${name}.`);
    }
    seen.add(memberName);
  }

  const hasConstructor = functions.some((f) => (f.data as FunctionNodeData).isConstructor);
  if (
    functions.length === 0 &&
    customs.length === 0 &&
    (kind === "contract" || kind === "abstract")
  ) {
    warnings.push(`No Function nodes connected to contract "${name}".`);
  }
  // Base constructor arguments (e.g. Ownable(msg.sender)) have to hang off a
  // constructor. When the contract has no constructor node we generate an empty
  // one rather than silently dropping the arguments — solc rejects a derived
  // contract whose parent needs arguments that nobody passes.
  const baseCtorCalls = (contractData.baseConstructorCalls || "").trim();
  const needsAutoConstructor =
    !hasConstructor && !!baseCtorCalls && (kind === "contract" || kind === "abstract");
  if (baseCtorCalls && kind !== "contract" && kind !== "abstract") {
    warnings.push(`Base constructor calls on ${kind} "${name}" were ignored.`);
  }
  const autoConstructor: MemberText | null = needsAutoConstructor
    ? {
        type: "function",
        text: `    constructor() ${baseCtorCalls} {}`,
        compact: false,
        hasDocs: false,
      }
    : null;
  for (const custom of customs) {
    if (scopeOf(custom) !== "member") {
      warnings.push(
        `Custom code "${(custom.data as CustomNodeData).label}" is set to ${scopeOf(custom)} scope, so it is emitted at the top of the file, not inside ${name}.`
      );
    }
  }

  // ── member emitters ───────────────────────────────────────────────────────
  const emitStruct = (node: FlowNode): MemberText => {
    const data = node.data as StructNodeData;
    const fields = data.fields
      .filter((f) => f.name && f.type)
      .map((f) => `        ${f.type} ${f.name};`)
      .join("\n");
    const docs = emitDocs(data.docs, 4);
    return {
      type: "struct",
      text: `${docs}    struct ${data.name || "Unnamed"} {\n${fields || "        // no fields"}\n    }`,
      compact: false,
      hasDocs: !!docs,
    };
  };

  const emitEvent = (node: FlowNode): MemberText => {
    const data = node.data as EventNodeData;
    const sig = data.params
      .filter((p) => p.type?.trim())
      .map((p) => `${p.type}${p.indexed ? " indexed" : ""}${p.name ? ` ${p.name}` : ""}`)
      .join(", ");
    const docs = emitDocs(data.docs, 4);
    return {
      type: "event",
      text: `${docs}    event ${data.name || "Unnamed"}(${sig});`,
      compact: true,
      hasDocs: !!docs,
    };
  };

  const emitMapping = (node: FlowNode): MemberText => {
    const data = node.data as MappingNodeData;
    const docs = emitDocs(data.docs, 4);
    return {
      type: "mapping",
      text: `${docs}    mapping(${data.keyType || "address"} => ${data.valueType || "uint256"}) ${data.visibility} ${data.name || "unnamedMapping"};`,
      compact: true,
      hasDocs: !!docs,
    };
  };

  const emitVariable = (node: FlowNode): MemberText => {
    const data = node.data as VariableNodeData;
    const modKw =
      data.mutability === "constant"
        ? " constant"
        : data.mutability === "immutable"
        ? " immutable"
        : "";
    const assignment = data.initialValue?.trim() ? ` = ${data.initialValue.trim()}` : "";
    const docs = emitDocs(data.docs, 4);
    return {
      type: "variable",
      text: `${docs}    ${data.varType || "uint256"} ${data.visibility}${modKw} ${data.name || "unnamedVar"}${assignment};`,
      compact: true,
      hasDocs: !!docs,
    };
  };

  const emitModifier = (node: FlowNode): MemberText => {
    const data = node.data as ModifierNodeData;
    const sig = paramsToSig(data.params, structNames);
    const body = data.body?.trim() || "_;";
    const attrs = data.attributes?.trim() ? ` ${data.attributes.trim()}` : "";
    const docs = emitDocs(data.docs, 4);
    return {
      type: "modifier",
      text: `${docs}    modifier ${data.name || "unnamedModifier"}(${sig})${attrs} {\n${indent(body, 8)}\n    }`,
      compact: false,
      hasDocs: !!docs,
    };
  };

  const emitFunction = (node: FlowNode): MemberText => {
    const data = node.data as FunctionNodeData;
    const connectedModNames = modifiersAppliedTo(node.id, nodes, edges)
      .map((m) => nameOf(m))
      .filter(Boolean);
    const extraMods = splitTopLevel(data.extraModifiers || "");
    const modifierNames = [...extraMods, ...connectedModNames];

    const paramSig = paramsToSig(data.params, structNames);
    const returnSig = paramsToSig(data.returns, structNames);
    const returns = returnSig ? [`returns (${returnSig})`] : [];
    const mutability = data.stateMutability !== "nonpayable" ? [data.stateMutability] : [];
    const docs = emitDocs(data.docs, 4);

    let header: string;
    if (data.isConstructor) {
      const baseCalls = (contractData.baseConstructorCalls || "").trim();
      header = [
        `constructor(${paramSig})`,
        ...(baseCalls ? [baseCalls] : []),
        ...(data.stateMutability === "payable" ? ["payable"] : []),
        ...modifierNames,
      ].join(" ");
    } else if (data.special === "receive") {
      header = ["receive()", "external", "payable", ...modifierNames].join(" ");
    } else if (data.special === "fallback") {
      header = [
        `fallback(${paramSig})`,
        "external",
        ...mutability,
        ...modifierNames,
        ...returns,
      ].join(" ");
    } else {
      header = [
        `function ${data.name || "unnamedFunction"}(${paramSig})`,
        data.visibility,
        ...mutability,
        ...modifierNames,
        ...returns,
      ].join(" ");
    }

    // Interface functions never have a body; abstract contracts opt in per node.
    if (isInterface || data.noBody) {
      return { type: "function", text: `${docs}    ${header};`, compact: false, hasDocs: !!docs };
    }

    const body = data.body?.trim() ?? "";
    const text = body
      ? `${docs}    ${header} {\n${indent(body, 8)}\n    }`
      : `${docs}    ${header} {}`;
    return { type: "function", text, compact: false, hasDocs: !!docs };
  };

  const emitCustom = (node: FlowNode): MemberText => {
    const code = ((node.data as CustomNodeData).code ?? "").replace(/\s+$/, "");
    return {
      type: "custom",
      text: indent(dedent(code).replace(/^\s*\n/, ""), 4),
      compact: false,
      hasDocs: false,
    };
  };

  const emitters: Record<string, (n: FlowNode) => MemberText> = {
    struct: emitStruct,
    event: emitEvent,
    mapping: emitMapping,
    variable: emitVariable,
    modifier: emitModifier,
    function: emitFunction,
    custom: emitCustom,
  };

  const memberCustoms = customs.filter((n) => scopeOf(n) === "member");

  // ── ordering ──────────────────────────────────────────────────────────────
  let bodyText: string;
  if ((contractData.memberOrder ?? "grouped") === "source") {
    const emitted: MemberText[] = members
      .filter((n) => n.type !== "custom" || scopeOf(n) === "member")
      .map((n) => emitters[n.type as string]?.(n))
      .filter((m): m is MemberText => !!m && m.text.trim().length > 0);

    if (autoConstructor) {
      const firstFn = emitted.findIndex((m) => m.type === "function");
      emitted.splice(firstFn === -1 ? emitted.length : firstFn, 0, autoConstructor);
    }

    bodyText = emitted
      .map((m, i) => {
        if (i === 0) return m.text;
        const prev = emitted[i - 1];
        const tight = prev.compact && m.compact && !m.hasDocs;
        return (tight ? "\n" : "\n\n") + m.text;
      })
      .join("");
  } else {
    const group = (list: FlowNode[], joiner: string) =>
      list
        .map((n) => emitters[n.type as string](n).text)
        .filter((t) => t.trim())
        .join(joiner);

    bodyText = [
      group(memberCustoms, "\n\n"),
      group(structs, "\n\n"),
      group(
        members.filter((n) => n.type === "event"),
        "\n"
      ),
      [group(mappings, "\n"), group(variables, "\n")].filter(Boolean).join("\n"),
      group(
        members.filter((n) => n.type === "modifier"),
        "\n\n"
      ),
      [autoConstructor?.text ?? "", group(functions, "\n\n")].filter(Boolean).join("\n\n"),
    ]
      .filter((b) => b.trim().length > 0)
      .join("\n\n");
  }

  // ── declaration line ──────────────────────────────────────────────────────
  const parents = splitTopLevel(contractData.inherits || "");
  if (kind === "library" && parents.length) {
    warnings.push(`Library "${name}" can't inherit from other contracts — "is" was dropped.`);
  }
  const inheritsClause = parents.length && kind !== "library" ? ` is ${parents.join(", ")}` : "";
  const keyword = kind === "abstract" ? "abstract contract" : kind;
  const docs = emitDocs(contractData.docs, 0);
  const block = `${docs}${keyword} ${name}${inheritsClause} {\n\n${bodyText}${bodyText ? "\n" : ""}}`;

  return {
    block,
    info: { name, kind, deployable: kind === "contract" },
    parents: parents.map(parentName),
    errors,
    warnings,
  };
}

/* ------------------------------------------------------------------ */
/* Imports                                                             */
/* ------------------------------------------------------------------ */

const IMPORT_STATEMENT = /\bimport\s+([^;]+);/g;

function explicitImportPaths(headerCode: string): Set<string> {
  const paths = new Set<string>();
  for (const match of headerCode.matchAll(IMPORT_STATEMENT)) {
    const quoted = match[1].match(/["']([^"']+)["']/);
    if (quoted) paths.add(quoted[1]);
  }
  return paths;
}

/**
 * A plain `import "./Something.sol";` pulls in names we can't see, so when one
 * is present we leave imports entirely to the source instead of guessing.
 */
function hasOpaqueImport(headerCode: string): boolean {
  for (const match of headerCode.matchAll(IMPORT_STATEMENT)) {
    const plain = match[1].match(/^\s*["']([^"']+)["']\s*$/);
    if (plain && !plain[1].startsWith("@openzeppelin/")) return true;
  }
  return false;
}

function declaredNames(code: string): Set<string> {
  const names = new Set<string>();
  const declaration =
    /\b(?:contract|interface|library|struct|enum|error|event|type|function)\s+([A-Za-z_$][\w$]*)/g;
  for (const match of code.matchAll(declaration)) names.add(match[1]);
  return names;
}

/** Imports for every known OpenZeppelin symbol the generated code uses. */
function inferImports(bodyCode: string, alreadyImported: Set<string>): string[] {
  const stripped = stripCommentsAndStrings(bodyCode);
  const used = new Set(stripped.match(/[A-Za-z_$][\w$]*/g) ?? []);
  const local = declaredNames(stripped);

  const paths = new Set<string>();
  for (const [symbol, path] of Object.entries(OZ_SYMBOLS)) {
    if (used.has(symbol) && !local.has(symbol) && !alreadyImported.has(path)) paths.add(path);
  }
  return [...paths].sort().map((p) => `import "${p}";`);
}

/* ------------------------------------------------------------------ */
/* Public entry point                                                  */
/* ------------------------------------------------------------------ */

export interface CompileOptions {
  /** Contract to compile / deploy. Falls back to a sensible default. */
  target?: string | null;
}

function pickTarget(
  infos: CompiledContractInfo[],
  inheritedNames: Set<string>,
  requested?: string | null
): string {
  const deployable = infos.filter((i) => i.deployable);
  if (requested && deployable.some((i) => i.name === requested)) return requested;
  // Prefer a contract nothing else inherits from; among those, the last one
  // in the file (flattened sources conventionally end with the main contract).
  const leaves = deployable.filter((i) => !inheritedNames.has(i.name));
  const pool = leaves.length ? leaves : deployable;
  if (pool.length) return pool[pool.length - 1].name;
  return infos.length ? infos[infos.length - 1].name : "";
}

export function compileToSolidity(
  nodes: FlowNode[],
  edges: FlowEdge[],
  options: CompileOptions = {}
): CompileResult {
  const contractNodes = nodes.filter((n) => n.type === "contract");

  if (contractNodes.length === 0) {
    return {
      code: "// Add a Contract node to the canvas to start generating Solidity.",
      contractName: "",
      errors: ["No Contract node found on the canvas."],
      warnings: [],
      contracts: [],
      canDeploy: false,
    };
  }

  const errors: string[] = [];
  const warnings: string[] = [];

  const structNames = new Set(
    nodes.filter((n) => n.type === "struct").map((n) => nameOf(n)).filter(Boolean)
  );

  const ordered = orderContracts(contractNodes, errors);
  const compiled = ordered.map((c) => compileContract(c, nodes, edges, structNames));
  for (const c of compiled) {
    errors.push(...c.errors);
    warnings.push(...c.warnings);
  }

  // Custom nodes that never made it into the output.
  const connectedTargets = new Set(
    edges.filter((e) => contractNodes.some((c) => c.id === e.source)).map((e) => e.target)
  );
  for (const node of nodes) {
    if (node.type === "custom" && scopeOf(node) === "member" && !connectedTargets.has(node.id)) {
      warnings.push(
        `Custom code "${(node.data as CustomNodeData).label}" isn't connected to a contract, so it is not in the output.`
      );
    }
  }

  // ── file-level pieces ─────────────────────────────────────────────────────
  const codeOf = (n: FlowNode) => ((n.data as CustomNodeData).code ?? "").trim();
  const headerCode = nodes
    .filter((n) => n.type === "custom" && scopeOf(n) === "header")
    .map(codeOf)
    .filter(Boolean)
    .join("\n");
  const fileBlocks = nodes
    .filter((n) => n.type === "custom" && scopeOf(n) === "file")
    .map(codeOf)
    .filter(Boolean);

  const bodyCode = [...fileBlocks, ...compiled.map((c) => c.block)].join("\n\n");

  // ── imports ───────────────────────────────────────────────────────────────
  const explicitPaths = explicitImportPaths(headerCode);
  const inferenceAllowed = !hasOpaqueImport(headerCode);
  const inferred = inferenceAllowed ? inferImports(bodyCode, explicitPaths) : [];

  if (inferenceAllowed && explicitPaths.size === 0) {
    const local = declaredNames(stripCommentsAndStrings(bodyCode));
    const reported = new Set<string>();
    for (const c of compiled) {
      for (const parent of c.parents) {
        if (!parent || reported.has(parent) || local.has(parent) || OZ_SYMBOLS[parent]) continue;
        reported.add(parent);
        warnings.push(`Unknown parent "${parent}" — no import added.`);
      }
    }
  }

  const importBlock = [headerCode, ...inferred].filter(Boolean).join("\n");

  // ── assemble the file ─────────────────────────────────────────────────────
  const first = contractNodes[0].data as ContractNodeData;
  const sections = [importBlock, fileBlocks.join("\n\n"), compiled.map((c) => c.block).join("\n\n")]
    .filter((s) => s.trim().length > 0)
    .join("\n\n");

  const code = `// SPDX-License-Identifier: ${first.license || "MIT"}
pragma solidity ${first.pragma || "^0.8.24"};

${sections}
`;

  const infos = compiled.map((c) => c.info);
  const inheritedNames = new Set(compiled.flatMap((c) => c.parents));
  const contractName = pickTarget(infos, inheritedNames, options.target);
  const canDeploy = infos.some((i) => i.deployable);
  if (!canDeploy) {
    warnings.push(
      "Nothing here can be deployed — every contract is abstract, an interface or a library."
    );
  }

  return { code, contractName, errors, warnings, contracts: infos, canDeploy };
}
