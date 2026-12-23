import { parse } from "@solidity-parser/parser";
import type {
  ASTNode,
  BaseASTNode,
  ContractDefinition,
  EnumDefinition,
  EventDefinition,
  FunctionDefinition,
  ModifierDefinition,
  PragmaDirective,
  SourceUnit,
  StateVariableDeclaration,
  StructDefinition,
  UserDefinedTypeName,
  VariableDeclaration,
} from "@solidity-parser/parser/dist/src/ast-types";
import type {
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
import { OZ_SYMBOLS } from "@/lib/compiler";
import { autoLayout } from "@/lib/templates";
import { SOLC_VERSION } from "@/lib/solc-version";

/* ------------------------------------------------------------------ */
/* Solidity → canvas nodes.                                            */
/*                                                                     */
/* Deterministic and offline: the source is parsed into an AST and     */
/* every construct is mapped to a node. Function and modifier bodies   */
/* are copied from the source text rather than rebuilt from the AST,   */
/* so the logic comes through exactly as written. Anything the node    */
/* types can't express is carried in a Custom code node instead of     */
/* being dropped, and the importer says so.                            */
/* ------------------------------------------------------------------ */

export interface ImportDiagnostic {
  level: "error" | "warning" | "info";
  message: string;
  line?: number;
  column?: number;
}

export interface ImportStats {
  contracts: number;
  variables: number;
  mappings: number;
  structs: number;
  events: number;
  modifiers: number;
  functions: number;
  custom: number;
}

export interface ContractSummary {
  name: string;
  kind: ContractKind;
  members: { type: string; name: string }[];
}

export interface ImportResult {
  /** False when the source has syntax errors or nothing importable. */
  ok: boolean;
  nodes: FlowNode[];
  edges: FlowEdge[];
  diagnostics: ImportDiagnostic[];
  stats: ImportStats;
  contracts: ContractSummary[];
}

const emptyStats = (): ImportStats => ({
  contracts: 0,
  variables: 0,
  mappings: 0,
  structs: 0,
  events: 0,
  modifiers: 0,
  functions: 0,
  custom: 0,
});

let sequence = 0;
function newId(prefix: string) {
  sequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${sequence}`;
}

/* ------------------------------------------------------------------ */
/* OpenZeppelin 4 → 5 import paths                                     */
/* ------------------------------------------------------------------ */

const OZ_RENAMED: Record<string, string> = {
  "@openzeppelin/contracts/security/ReentrancyGuard.sol":
    "@openzeppelin/contracts/utils/ReentrancyGuard.sol",
  "@openzeppelin/contracts/security/Pausable.sol": "@openzeppelin/contracts/utils/Pausable.sol",
  "@openzeppelin/contracts/token/ERC20/extensions/draft-ERC20Permit.sol":
    "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol",
  "@openzeppelin/contracts/token/ERC20/extensions/draft-IERC20Permit.sol":
    "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol",
};

/** Present in OpenZeppelin 4, gone in 5 — there is no drop-in replacement. */
const OZ_REMOVED = [
  "@openzeppelin/contracts/utils/Counters.sol",
  "@openzeppelin/contracts/finance/PaymentSplitter.sol",
  "@openzeppelin/contracts/security/PullPayment.sol",
  "@openzeppelin/contracts/utils/Timers.sol",
  "@openzeppelin/contracts/token/ERC777/",
  "@openzeppelin/contracts/token/ERC20/utils/TokenTimelock.sol",
];

export const OZ_IMPORT_RULES = { renamed: OZ_RENAMED, removed: OZ_REMOVED };

/**
 * Applies the same OpenZeppelin 4 → 5 path renames the importer makes, but to
 * the raw source text. Used so "Verify with compiler" compares like with like:
 * the pasted source can't compile against OpenZeppelin 5 until its import
 * paths are updated, and the generated code already has them.
 */
export function rewriteOpenZeppelinImports(source: string): string {
  let out = source;
  for (const [from, to] of Object.entries(OZ_RENAMED)) {
    if (out.includes(from)) out = out.split(from).join(to);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Pragma check                                                        */
/* ------------------------------------------------------------------ */

type Version = [number, number, number];

function parseVersion(raw: string): { v: Version; parts: number } | null {
  const m = raw.trim().match(/^v?(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?$/i);
  if (!m) return null;
  const num = (s: string | undefined) => (s && /^\d+$/.test(s) ? Number(s) : 0);
  const parts = [m[1], m[2], m[3]].filter((p) => p !== undefined && /^\d+$/.test(p)).length;
  return { v: [num(m[1]), num(m[2]), num(m[3])], parts };
}

function compareVersions(a: Version, b: Version) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}

/** true / false, or null when the range uses syntax this small checker doesn't know. */
export function pragmaAllows(range: string, version: string): boolean | null {
  const target = parseVersion(version)?.v;
  if (!target) return null;

  for (const alternative of range.split("||")) {
    const tokens = alternative.trim().match(/(?:[\^~]|[<>]=?|=)?\s*v?[\dx*][\w.*-]*/gi);
    if (!tokens) return null;
    let all = true;

    for (const token of tokens) {
      const m = token.match(/^([\^~]|[<>]=?|=)?\s*(.+)$/);
      if (!m) return null;
      const parsed = parseVersion(m[2]);
      if (!parsed) return null;
      const { v, parts } = parsed;
      const op = m[1] ?? "=";
      let ok: boolean;
      switch (op) {
        case "^": {
          const upper: Version = v[0] > 0 ? [v[0] + 1, 0, 0] : v[1] > 0 ? [0, v[1] + 1, 0] : [0, 0, v[2] + 1];
          ok = compareVersions(target, v) >= 0 && compareVersions(target, upper) < 0;
          break;
        }
        case "~": {
          const upper: Version = parts >= 2 ? [v[0], v[1] + 1, 0] : [v[0] + 1, 0, 0];
          ok = compareVersions(target, v) >= 0 && compareVersions(target, upper) < 0;
          break;
        }
        case ">=":
          ok = compareVersions(target, v) >= 0;
          break;
        case ">":
          ok = compareVersions(target, v) > 0;
          break;
        case "<=":
          ok = compareVersions(target, v) <= 0;
          break;
        case "<":
          ok = compareVersions(target, v) < 0;
          break;
        default:
          // bare "0.8.20" is exact; "0.8" / "0.8.x" matches any patch
          ok =
            parts >= 3
              ? compareVersions(target, v) === 0
              : target[0] === v[0] && (parts < 2 || target[1] === v[1]);
      }
      if (!ok) all = false;
    }
    if (all) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

/** Strips the common indent from a function body copied out of the source. */
function dedentBody(inner: string): string {
  const startsOnBraceLine = !/^[ \t]*\n/.test(inner);
  const lines = inner.replace(/\s+$/, "").replace(/\t/g, "    ").split("\n");
  while (lines.length && lines[0].trim() === "") lines.shift();
  if (!lines.length) return "";

  const measured = (startsOnBraceLine ? lines.slice(1) : lines).filter((l) => l.trim());
  const indent = measured.length
    ? Math.min(...measured.map((l) => l.length - l.trimStart().length))
    : 0;

  return lines
    .map((l, i) => {
      if (startsOnBraceLine && i === 0) return l.trimStart();
      const own = l.length - l.trimStart().length;
      return l.slice(Math.min(indent, own));
    })
    .join("\n")
    .trim();
}

interface GapComment {
  text: string;
  /** Starts on the same line the gap begins (i.e. trails the previous item). */
  sameLine: boolean;
}

function gapComments(source: string, from: number, to: number): GapComment[] {
  if (to <= from) return [];
  const gap = source.slice(from, to);
  const found: GapComment[] = [];
  for (const m of gap.matchAll(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g)) {
    const before = gap.slice(0, m.index ?? 0);
    found.push({ text: m[0].replace(/[ \t]+$/, ""), sameLine: !before.includes("\n") });
  }
  return found;
}

/** Index just past the `{` that opens a contract body, skipping comments. */
function bodyStart(source: string, from: number): number {
  let i = from;
  while (i < source.length) {
    if (source.startsWith("//", i)) {
      const nl = source.indexOf("\n", i);
      i = nl === -1 ? source.length : nl + 1;
    } else if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
    } else if (source[i] === "{") {
      return i + 1;
    } else {
      i += 1;
    }
  }
  return from;
}

/** Source of a line without a trailing // comment (quotes respected), or "" for comment-only lines. */
function codeOfLine(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*")) return "";
  let quote = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "/" && raw[i + 1] === "/") return raw.slice(0, i).trimEnd();
  }
  return raw.trimEnd();
}

/** The nearest line above `errLine` (1-based) that has code on it. */
function previousCodeLine(
  lines: string[],
  errLine: number
): { line: number; code: string; endColumn: number } | null {
  for (let i = errLine - 2; i >= 0 && i >= errLine - 12; i--) {
    const code = codeOfLine(lines[i]);
    if (code.trim()) return { line: i + 1, code: code.trim(), endColumn: code.length + 1 };
  }
  return null;
}

function cleanParserMessage(message: string): string {
  const unexpected = message.match(/^(?:mismatched|extraneous) input '([\s\S]*?)' expecting/);
  if (unexpected) return `Unexpected '${unexpected[1]}'`;
  const noViable = message.match(/^no viable alternative at input '([\s\S]*)'$/);
  if (noViable) return `Can't make sense of '${noViable[1].replace(/\s+/g, " ").trim()}'`;
  return message;
}

/* ------------------------------------------------------------------ */
/* Importer                                                            */
/* ------------------------------------------------------------------ */

interface ParseError {
  message: string;
  line: number;
  column: number;
}

interface Invocation {
  name: string;
  text: string;
  argCount: number;
}

interface PendingFunction {
  node: FlowNode;
  attributes: string[];
  invocations: Invocation[];
  isConstructor: boolean;
}

export function importSolidity(rawSource: string): ImportResult {
  const source = rawSource.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const diagnostics: ImportDiagnostic[] = [];

  const fail = (): ImportResult => ({
    ok: false,
    nodes: [],
    edges: [],
    diagnostics,
    stats: emptyStats(),
    contracts: [],
  });

  if (!source.trim()) {
    diagnostics.push({ level: "info", message: "Paste Solidity to see what it becomes." });
    return fail();
  }

  /* ── parse ─────────────────────────────────────────────────────────────── */
  const reportParseErrors = (errors: ParseError[]) => {
    const lines = source.split("\n");
    let hinted = false;
    errors.slice(0, 6).forEach((e) => {
      let message = cleanParserMessage(e.message);
      let line = e.line;
      let column = e.column + 1;
      // The parser reports the token it choked on, which is usually the line *after* the real
      // mistake. Point at the likely culprit instead — a missing ';' or '}' is by far the most common.
      const stopped = message.match(/^Unexpected '([\s\S]*)'$/);
      if (!hinted && stopped) {
        if (stopped[1] === "<EOF>") {
          message = "The file ends before everything is closed — a '}' is probably missing";
          hinted = true;
        } else {
          const prev = previousCodeLine(lines, e.line);
          if (prev && !/[;{}(,\[]$/.test(prev.code)) {
            message = `Expected ';' at the end of this line (the parser stopped at '${stopped[1]}' on line ${e.line})`;
            line = prev.line;
            column = prev.endColumn;
            hinted = true;
          }
        }
      }
      diagnostics.push({ level: "error", message, line, column });
    });
    if (errors.length > 6) {
      diagnostics.push({ level: "error", message: `…and ${errors.length - 6} more syntax errors.` });
    }
  };

  let ast: SourceUnit & { errors?: ParseError[] };
  try {
    ast = parse(source, { range: true, loc: true, tolerant: true }) as SourceUnit & {
      errors?: ParseError[];
    };
  } catch (e) {
    const errors = (e as { errors?: ParseError[] }).errors;
    if (errors?.length) reportParseErrors(errors);
    else {
      diagnostics.push({
        level: "error",
        message: e instanceof Error ? e.message : "Could not parse this source.",
      });
    }
    return fail();
  }
  if (ast.errors?.length) {
    reportParseErrors(ast.errors);
    return fail();
  }

  /* ── helpers bound to this source ──────────────────────────────────────── */
  const range = (node: BaseASTNode): [number, number] => node.range as [number, number];
  const text = (node: BaseASTNode) => {
    const [start, end] = range(node);
    return source.slice(start, end + 1);
  };
  const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
  const typeText = (node: BaseASTNode | null | undefined) => (node ? oneLine(text(node)) : "");
  const lineOf = (node: BaseASTNode) => node.loc?.start.line;

  const paramRows = (list: VariableDeclaration[] | null | undefined) =>
    (list ?? []).map((p) => ({
      id: newId("row"),
      name: p.name ?? "",
      type: [typeText(p.typeName), p.storageLocation].filter(Boolean).join(" "),
    }));

  const blockInner = (block: BaseASTNode) => {
    const [start, end] = range(block);
    return dedentBody(source.slice(start + 1, end));
  };

  const overrideText = (list: UserDefinedTypeName[] | null | undefined) =>
    list === null || list === undefined
      ? null
      : list.length
      ? `override(${list.map((o) => o.namePath).join(", ")})`
      : "override";

  /* ── file-level facts ──────────────────────────────────────────────────── */
  const licenseMatch = source.match(/SPDX-License-Identifier:\s*([^\s*]+)/);
  const license = licenseMatch ? licenseMatch[1] : "UNLICENSED";
  if (!licenseMatch) {
    diagnostics.push({
      level: "info",
      message: "No SPDX license line found — the Contract node uses UNLICENSED. Change it if needed.",
    });
  }

  const contractDefs = ast.children.filter(
    (c): c is ContractDefinition => c.type === "ContractDefinition"
  );
  if (contractDefs.length === 0) {
    diagnostics.push({
      level: "error",
      message: "No contract, interface or library found — there is nothing to put on the canvas.",
    });
    return fail();
  }
  const localContractNames = new Set(contractDefs.map((c) => c.name));
  if (localContractNames.size !== contractDefs.length) {
    diagnostics.push({
      level: "warning",
      message: "Two or more contracts share a name; solc will reject this file.",
    });
  }

  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const summaries: ContractSummary[] = [];
  const keptAsCustom: string[] = [];

  let pragma = "";
  const headerLines: string[] = [];
  let pending: string[] = []; // comments waiting for the next node that can carry them

  const link = (source: string, target: string, dashed = false) =>
    edges.push({
      id: newId("edge"),
      source,
      target,
      style: { strokeWidth: 2, ...(dashed ? { strokeDasharray: "5 3" } : {}) },
      animated: dashed,
    });

  const customNode = (
    label: string,
    code: string,
    scope: CustomScope,
    at?: BaseASTNode
  ): FlowNode => {
    keptAsCustom.push(label);
    if (at && scope !== "header") {
      diagnostics.push({
        level: "info",
        message: `Kept “${label}” as a Custom code node — it has no dedicated node type.`,
        line: lineOf(at),
      });
    }
    return {
      id: newId("custom"),
      type: "custom",
      position: { x: 0, y: 0 },
      data: { label, code, scope } satisfies CustomNodeData,
    };
  };

  const labelFor = (node: ASTNode | BaseASTNode): string => {
    const named = node as { name?: string | null; type: string };
    switch (node.type) {
      case "EnumDefinition":
        return `enum ${(node as EnumDefinition).name}`;
      case "CustomErrorDefinition":
        return `error ${named.name}`;
      case "TypeDefinition":
        return `type ${named.name}`;
      case "StructDefinition":
        return `struct ${named.name}`;
      case "EventDefinition":
        return `event ${named.name}`;
      case "ModifierDefinition":
        return `modifier ${named.name}`;
      case "FileLevelConstant":
        return `constant ${named.name}`;
      case "FunctionDefinition":
        return `function ${named.name ?? ""}`.trim();
      default: {
        const first = oneLine(text(node)).slice(0, 38);
        return first.length < oneLine(text(node)).length ? `${first}…` : first;
      }
    }
  };

  /* ── one contract ──────────────────────────────────────────────────────── */
  const importContract = (def: ContractDefinition, docs: string) => {
    if (def.storageLayout) {
      // `contract A layout at <slot>` has no field on the Contract node, so carry it whole.
      nodes.push(
        customNode(
          `${def.kind} ${def.name}`,
          [docs, text(def)].filter(Boolean).join("\n"),
          "file",
          def
        )
      );
      return;
    }

    const kind = (["contract", "abstract", "interface", "library"].includes(def.kind)
      ? def.kind
      : "contract") as ContractKind;
    const contractId = newId("contract");
    const baseNames = new Set(def.baseContracts.map((b) => b.baseName.namePath));
    const isBaseCall = (name: string) =>
      baseNames.has(name) || localContractNames.has(name) || name in OZ_SYMBOLS;

    const contractData: ContractNodeData = {
      label: "Contract",
      name: def.name,
      license,
      pragma: pragma || "^0.8.24",
      inherits: def.baseContracts.map((b) => oneLine(text(b))).join(", "),
      baseConstructorCalls: "",
      kind,
      memberOrder: "source",
      ...(docs ? { docs } : {}),
    };
    const contractNode: FlowNode = {
      id: contractId,
      type: "contract",
      position: { x: 0, y: 0 },
      data: contractData,
    };
    nodes.push(contractNode);

    const members: FlowNode[] = [];
    const pendingFunctions: PendingFunction[] = [];
    const baseCalls: Invocation[] = [];
    const modifierIdByName = new Map<string, { id: string; paramCount: number }>();

    const attach = (node: FlowNode) => {
      members.push(node);
      nodes.push(node);
      link(contractId, node.id);
    };

    const withDocs = <T extends object>(data: T, docsText: string): T =>
      docsText ? { ...data, docs: docsText } : data;

    const memberAsCustom = (sub: BaseASTNode, docsText: string, label = labelFor(sub)) =>
      customNode(label, [docsText, text(sub)].filter(Boolean).join("\n"), "member", sub);

    /** One contract member → one node (or a Custom node when nothing fits). */
    const importMember = (sub: BaseASTNode, docsText: string): FlowNode => {
      switch (sub.type) {
        case "StateVariableDeclaration": {
          const decl = sub as StateVariableDeclaration;
          const v = decl.variables[0];
          if (decl.variables.length !== 1 || !v.typeName || !v.name) {
            return memberAsCustom(sub, docsText);
          }
          if (v.isTransient) return memberAsCustom(sub, docsText, `${v.name} (transient)`);
          if (v.override !== null) return memberAsCustom(sub, docsText, v.name);

          const visibility = v.visibility === "default" || !v.visibility ? "internal" : v.visibility;

          // Everything after the "=" up to the closing ";" is the initial value.
          let initialValue = "";
          if (decl.initialValue) {
            const declText = text(decl);
            const afterName = (v.identifier ? range(v.identifier)[1] : range(v)[1]) - range(decl)[0] + 1;
            const eq = declText.indexOf("=", afterName);
            if (eq !== -1) {
              initialValue = declText.slice(eq + 1, declText.lastIndexOf(";")).trim();
            }
          }

          if (v.typeName.type === "Mapping") {
            if (v.isDeclaredConst || v.isImmutable || initialValue) {
              return memberAsCustom(sub, docsText, v.name);
            }
            const mapping = v.typeName as unknown as {
              keyType: BaseASTNode;
              keyName: { name: string } | null;
              valueType: BaseASTNode;
              valueName: { name: string } | null;
            };
            return {
              id: newId("mapping"),
              type: "mapping",
              position: { x: 0, y: 0 },
              data: withDocs(
                {
                  label: "Mapping",
                  name: v.name,
                  keyType: [typeText(mapping.keyType), mapping.keyName?.name]
                    .filter(Boolean)
                    .join(" "),
                  valueType: [typeText(mapping.valueType), mapping.valueName?.name]
                    .filter(Boolean)
                    .join(" "),
                  visibility,
                } satisfies MappingNodeData,
                docsText
              ),
            };
          }

          return {
            id: newId("variable"),
            type: "variable",
            position: { x: 0, y: 0 },
            data: withDocs(
              {
                label: "Variable",
                name: v.name,
                varType: typeText(v.typeName),
                visibility,
                mutability: v.isDeclaredConst ? "constant" : v.isImmutable ? "immutable" : "mutable",
                initialValue,
              } satisfies VariableNodeData,
              docsText
            ),
          };
        }

        case "StructDefinition": {
          const def2 = sub as StructDefinition;
          return {
            id: newId("struct"),
            type: "struct",
            position: { x: 0, y: 0 },
            data: withDocs(
              {
                label: "Struct",
                name: def2.name,
                fields: def2.members.map((m) => ({
                  id: newId("row"),
                  name: m.name ?? "",
                  type: typeText(m.typeName),
                })),
              } satisfies StructNodeData,
              docsText
            ),
          };
        }

        case "EventDefinition": {
          const ev = sub as EventDefinition;
          if (ev.isAnonymous) return memberAsCustom(sub, docsText, `event ${ev.name} anonymous`);
          return {
            id: newId("event"),
            type: "event",
            position: { x: 0, y: 0 },
            data: withDocs(
              {
                label: "Event",
                name: ev.name,
                params: ev.parameters.map((p) => ({
                  id: newId("row"),
                  name: p.name ?? "",
                  type: typeText(p.typeName),
                  indexed: p.isIndexed,
                })),
              } satisfies EventNodeData,
              docsText
            ),
          };
        }

        case "ModifierDefinition": {
          const mod = sub as ModifierDefinition;
          if (!mod.body) return memberAsCustom(sub, docsText);
          const attributes = [mod.isVirtual ? "virtual" : null, overrideText(mod.override)]
            .filter(Boolean)
            .join(" ");
          const params = paramRows(mod.parameters);
          const node: FlowNode = {
            id: newId("modifier"),
            type: "modifier",
            position: { x: 0, y: 0 },
            data: withDocs(
              {
                label: "Modifier",
                name: mod.name,
                params,
                body: blockInner(mod.body),
                ...(attributes ? { attributes } : {}),
              } satisfies ModifierNodeData,
              docsText
            ),
          };
          modifierIdByName.set(mod.name, { id: node.id, paramCount: params.length });
          return node;
        }

        case "FunctionDefinition": {
          const fn = sub as FunctionDefinition;
          const special = fn.isReceiveEther ? "receive" : fn.isFallback ? "fallback" : undefined;
          const stateMutability =
            fn.stateMutability === "constant" ? "view" : fn.stateMutability ?? "nonpayable";
          const visibility = special
            ? "external"
            : fn.visibility === "default"
            ? "public"
            : fn.visibility;

          const attributes = [fn.isVirtual ? "virtual" : null, overrideText(fn.override)].filter(
            (a): a is string => !!a
          );
          const invocations: Invocation[] = fn.modifiers.map((m) => ({
            name: m.name,
            text: oneLine(text(m)),
            argCount: m.arguments?.length ?? 0,
          }));

          const node: FlowNode = {
            id: newId("function"),
            type: "function",
            position: { x: 0, y: 0 },
            data: withDocs(
              {
                label: "Function",
                name: fn.name ?? "",
                isConstructor: fn.isConstructor,
                ...(special ? { special } : {}),
                visibility,
                stateMutability,
                params: paramRows(fn.parameters),
                returns: paramRows(fn.returnParameters),
                body: fn.body ? blockInner(fn.body) : "",
                extraModifiers: "", // resolved once every modifier node exists
                ...(fn.body ? {} : { noBody: true }),
              } satisfies FunctionNodeData,
              docsText
            ),
          };
          pendingFunctions.push({
            node,
            attributes,
            invocations,
            isConstructor: fn.isConstructor,
          });
          return node;
        }

        default:
          return memberAsCustom(sub, docsText);
      }
    };

    /* walk the body in source order, keeping comments with the member they describe */
    const lastSpecifier = def.baseContracts.length
      ? range(def.baseContracts[def.baseContracts.length - 1])[1] + 1
      : range(def)[0];
    let cursor = bodyStart(source, lastSpecifier);
    let previous: FlowNode | null = null;

    const trail = (node: FlowNode, comment: string) => {
      const data = node.data as { docs?: string; code?: string };
      if (node.type === "custom") data.code = `${data.code ?? ""} ${comment}`;
      else data.docs = data.docs ? `${data.docs}\n${comment}` : comment;
    };

    for (const sub of def.subNodes) {
      const [start, end] = range(sub);
      const leading: string[] = [];
      for (const c of gapComments(source, cursor, start)) {
        if (previous && c.sameLine) trail(previous, c.text);
        else leading.push(c.text);
      }
      const node = importMember(sub, leading.join("\n"));
      attach(node);
      previous = node;
      cursor = end + 1;
    }

    // Comments between the last member and the closing brace.
    const closing = range(def)[1];
    const leftovers: string[] = [];
    for (const c of gapComments(source, cursor, closing)) {
      if (previous && c.sameLine) trail(previous, c.text);
      else leftovers.push(c.text);
    }
    if (leftovers.length) {
      const note = customNode("Comment", leftovers.join("\n"), "member");
      keptAsCustom.pop(); // a trailing comment isn't worth a "kept as custom" remark
      attach(note);
    }

    /* now that every modifier node exists, wire modifiers or keep them as text */
    for (const pf of pendingFunctions) {
      const data = pf.node.data as FunctionNodeData;
      const mods = pf.isConstructor
        ? pf.invocations.filter((i) => !isBaseCall(i.name))
        : pf.invocations;
      if (pf.isConstructor) baseCalls.push(...pf.invocations.filter((i) => isBaseCall(i.name)));

      // Edges carry no arguments, so only plain, parameterless local modifiers can be wired.
      const wireable =
        mods.length > 0 &&
        mods.every((m) => {
          const local = modifierIdByName.get(m.name);
          return !!local && local.paramCount === 0 && m.argCount === 0;
        });

      if (wireable) {
        for (const m of mods) link(modifierIdByName.get(m.name)!.id, pf.node.id, true);
        data.extraModifiers = pf.attributes.join(", ");
      } else {
        data.extraModifiers = [...pf.attributes, ...mods.map((m) => m.text)].join(", ");
      }
    }
    contractData.baseConstructorCalls = baseCalls.map((c) => c.text).join(" ");

    summaries.push({
      name: def.name,
      kind,
      members: members.map((n) => ({
        type: n.type as string,
        name:
          (n.data as { name?: string }).name ||
          (n.type === "function"
            ? (n.data as FunctionNodeData).isConstructor
              ? "constructor"
              : (n.data as FunctionNodeData).special ?? ""
            : (n.data as CustomNodeData).label ?? ""),
      })),
    });
  };

  /* ── top level, in source order ────────────────────────────────────────── */
  let cursor = 0;
  for (const child of ast.children) {
    const [start, end] = range(child);
    for (const c of gapComments(source, cursor, start)) {
      if (!/SPDX-License-Identifier/.test(c.text)) pending.push(c.text);
    }
    cursor = end + 1;

    switch (child.type) {
      case "PragmaDirective": {
        const p = child as PragmaDirective;
        if (p.name === "solidity" && !pragma) {
          pragma = p.value.trim();
          const allowed = pragmaAllows(pragma, SOLC_VERSION);
          if (allowed === false) {
            diagnostics.push({
              level: "warning",
              message: `This source asks for Solidity ${pragma}, but the built-in compiler is ${SOLC_VERSION}. The pragma is kept as written — change it on the Contract node (e.g. ^0.8.24) to compile here.`,
              line: lineOf(child),
            });
          }
        } else {
          headerLines.push(text(child));
        }
        break;
      }

      case "ImportDirective": {
        let line = text(child);
        const path = (child as { path: string }).path;
        const renamed = OZ_RENAMED[path];
        if (renamed) {
          line = line.replace(path, renamed);
          diagnostics.push({
            level: "info",
            message: `Updated import ${path.replace("@openzeppelin/contracts/", "")} → ${renamed.replace("@openzeppelin/contracts/", "")} (OpenZeppelin 5 layout).`,
            line: lineOf(child),
          });
        }
        if (OZ_REMOVED.some((r) => path.startsWith(r))) {
          diagnostics.push({
            level: "warning",
            message: `${path.replace("@openzeppelin/contracts/", "")} no longer exists in OpenZeppelin 5, which this builder compiles against.`,
            line: lineOf(child),
          });
        } else if (!path.startsWith("@openzeppelin/contracts/") && !path.startsWith("@openzeppelin/contracts-upgradeable/")) {
          diagnostics.push({
            level: "warning",
            message: `Import “${path}” can't be resolved by the built-in compiler — only @openzeppelin/contracts and @openzeppelin/contracts-upgradeable are available. The import is kept, so compile it in your own project.`,
            line: lineOf(child),
          });
        }
        headerLines.push(line);
        break;
      }

      case "ContractDefinition": {
        importContract(child as ContractDefinition, pending.join("\n"));
        pending = [];
        break;
      }

      default: {
        nodes.push(
          customNode(
            labelFor(child),
            [...pending, text(child)].join("\n"),
            "file",
            child
          )
        );
        pending = [];
      }
    }
  }

  // Comments after the last top-level item.
  const tail = gapComments(source, cursor, source.length)
    .map((c) => c.text)
    .filter((t) => !/SPDX-License-Identifier/.test(t));
  const loose = [...pending, ...tail];
  if (loose.length) {
    const note = customNode("Comment", loose.join("\n"), "file");
    keptAsCustom.pop();
    nodes.push(note);
  }

  if (headerLines.length) {
    nodes.unshift({
      id: newId("custom"),
      type: "custom",
      position: { x: 0, y: 0 },
      data: {
        label: "Imports & pragmas",
        code: headerLines.join("\n"),
        scope: "header",
      } satisfies CustomNodeData,
    });
  }

  if (!pragma) {
    diagnostics.push({
      level: "warning",
      message: "No `pragma solidity` line found — the Contract node uses ^0.8.24.",
    });
  }

  /* ── stats ─────────────────────────────────────────────────────────────── */
  const stats = emptyStats();
  for (const n of nodes) {
    switch (n.type) {
      case "contract":
        stats.contracts += 1;
        break;
      case "variable":
        stats.variables += 1;
        break;
      case "mapping":
        stats.mappings += 1;
        break;
      case "struct":
        stats.structs += 1;
        break;
      case "event":
        stats.events += 1;
        break;
      case "modifier":
        stats.modifiers += 1;
        break;
      case "function":
        stats.functions += 1;
        break;
      case "custom":
        // the header node isn't "unsupported code", it is the file's imports
        if ((n.data as CustomNodeData).scope !== "header") stats.custom += 1;
        break;
    }
  }

  if (keptAsCustom.length) {
    const shown = keptAsCustom.slice(0, 5).join(", ");
    const more = keptAsCustom.length > 5 ? `, +${keptAsCustom.length - 5} more` : "";
    // The per-construct infos above carry line numbers; this is the one-line summary.
    diagnostics.unshift({
      level: "info",
      message: `${keptAsCustom.length} construct${keptAsCustom.length === 1 ? "" : "s"} kept as Custom code: ${shown}${more}.`,
    });
  }

  return {
    ok: true,
    nodes: autoLayout(nodes, edges),
    edges,
    diagnostics,
    stats,
    contracts: summaries,
  };
}
