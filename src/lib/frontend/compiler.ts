import type {
  FlowNode, FlowEdge, CompiledFrontend, Diagnostics, Row, FrontendNodeType,
  PageNodeData, LayoutNodeData, ComponentNodeData, HookNodeData,
  UtilityNodeData, TypeNodeData, ApiNodeData, HttpMethod,
} from "@/types/frontend";

// ── identifiers, routes, placeholders ───────────────────────────────────────

const RESERVED = new Set(
  ("break case catch class const continue debugger default delete do else enum export extends false finally for " +
   "function if import in instanceof new null return super switch this throw true try typeof var void while with " +
   "yield let static implements interface package private protected public await async type any string number " +
   "boolean object symbol undefined unknown never").split(" ")
);

export const isIdent = (s: string) => /^[A-Za-z_$][\w$]*$/.test(s) && !RESERVED.has(s);
const isPascal = (s: string) => /^[A-Z][A-Za-z0-9]*$/.test(s);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface RouteParam { name: string; kind: "single" | "catchAll" | "optionalCatchAll" }

/** Validates an App Router path. Returns the dynamic params or an error message. */
export function parseRoute(route: string): { params: RouteParam[]; clean: string } | { error: string } {
  const clean = route.trim().replace(/^\/+|\/+$/g, "");
  if (!clean) return { params: [], clean: "" };
  const params: RouteParam[] = [];
  for (const seg of clean.split("/")) {
    let m: RegExpMatchArray | null;
    if ((m = seg.match(/^\[\[\.\.\.([A-Za-z_]\w*)\]\]$/))) params.push({ name: m[1], kind: "optionalCatchAll" });
    else if ((m = seg.match(/^\[\.\.\.([A-Za-z_]\w*)\]$/))) params.push({ name: m[1], kind: "catchAll" });
    else if ((m = seg.match(/^\[([A-Za-z_]\w*)\]$/))) params.push({ name: m[1], kind: "single" });
    else if (/^\([A-Za-z0-9_-]+\)$/.test(seg)) continue; // route group
    else if (/^[A-Za-z0-9._~-]+$/.test(seg) && seg !== "." && seg !== "..") continue;
    else return { error: `Route segment "${seg}" is not valid (use words, [param], [...rest], [[...rest]] or (group)).` };
  }
  const names = params.map((p) => p.name);
  if (new Set(names).size !== names.length) return { error: "Route has the same [param] name twice." };
  return { params, clean };
}

function paramsType(params: RouteParam[]): string {
  return `{ ${params
    .map((p) => `${p.name}${p.kind === "optionalCatchAll" ? "?" : ""}: ${p.kind === "single" ? "string" : "string[]"}`)
    .join("; ")} }`;
}

/** A value of `type` good enough to compile; the user replaces it. */
export function placeholderFor(type: string): string {
  const t = type.trim();
  if (t === "string") return '"TODO"';
  if (t === "number" || t === "bigint") return t === "bigint" ? "0n" : "0";
  if (t === "boolean") return "false";
  if (t === "null") return "null";
  if (t === "undefined" || t === "void") return "undefined";
  if (/^(React\.)?ReactNode$/.test(t)) return "null";
  if (t === "Date") return "new Date()";
  if (/\[\]$/.test(t) || /^(Readonly)?Array</.test(t)) return "[]";
  if (/^(Record|Partial)</.test(t)) return "{}";
  if (/^\(.*\)\s*=>/.test(t)) return /=>\s*void$/.test(t) ? "() => {}" : `() => { throw new Error("TODO"); }`;
  const first = t.split("|")[0].trim();
  if (/^(["'`]).*\1$/.test(first) || /^-?\d+(\.\d+)?$/.test(first)) return first;
  return `undefined as unknown as ${t}`;
}

const PLACEHOLDER_SAFE_IN_ATTR = (v: string) => (/^"[^"]*"$/.test(v) ? v : `{${v}}`);

// ── relations between node kinds ────────────────────────────────────────────

const ALLOWED: Record<FrontendNodeType, FrontendNodeType[]> = {
  page: ["component", "hook", "utility", "type"],
  layout: ["component", "hook", "utility", "type"],
  component: ["component", "hook", "utility", "type"],
  hook: ["hook", "utility", "type"],
  utility: ["utility", "type"],
  type: ["type"],
  api: ["utility", "type"],
};

/** Edges run from the file that imports to the file that is imported. */
export function canConnect(from: FrontendNodeType, to: FrontendNodeType): boolean {
  return ALLOWED[from]?.includes(to) ?? false;
}

const KIND_WORD: Record<FrontendNodeType, string> = {
  page: "page", layout: "layout", component: "component", hook: "hook",
  utility: "utility", type: "type", api: "API route",
};

// ── emit helpers ────────────────────────────────────────────────────────────

const REACT_VALUES = ["useState", "useEffect", "useCallback", "useMemo", "useRef", "useReducer", "useContext", "useId", "useTransition", "useDeferredValue", "useLayoutEffect"];
const REACT_TYPES = ["ReactNode", "ReactElement", "FormEvent", "ChangeEvent", "MouseEvent", "KeyboardEvent", "CSSProperties", "ComponentProps", "Dispatch", "SetStateAction", "RefObject", "HTMLAttributes"];

/** `import` lines for the React names that `code` uses and `extra` does not already import. */
function reactImports(code: string, extra: string, force: string[] = []): string[] {
  const has = (n: string) => new RegExp(`\\b${n}\\b`).test(extra);
  const values = REACT_VALUES.filter((n) => (force.includes(n) || new RegExp(`\\b${n}\\s*[(<]`).test(code)) && !has(n));
  if (/\buse\(/.test(code) && !has("use")) values.unshift("use");
  const types = REACT_TYPES.filter((n) => new RegExp(`(^|[^.\\w])${n}\\b`).test(code) && !has(n));
  const out: string[] = [];
  if (values.length) out.push(`import { ${values.join(", ")} } from "react";`);
  if (types.length) out.push(`import type { ${types.join(", ")} } from "react";`);
  return out;
}

function rowTs(r: Row): string {
  return `${r.name}${r.optional ? "?" : ""}: ${r.type.trim()}`;
}

function cleanLines(s: string): string[] {
  return s.split("\n").map((l) => l.trim()).filter(Boolean);
}

function indent(code: string, spaces: number): string {
  const pad = " ".repeat(spaces);
  return code.split("\n").map((l) => (l.trim() ? pad + l : l)).join("\n");
}

function dedent(code: string): string {
  const lines = code.replace(/\s+$/, "").split("\n");
  const min = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)![0].length), Infinity);
  return Number.isFinite(min) && min > 0 ? lines.map((l) => l.slice(min)).join("\n") : lines.join("\n");
}

const q = (s: string) => JSON.stringify(s);

// ── per-node file layout ────────────────────────────────────────────────────

interface Target {
  node: FlowNode;
  kind: FrontendNodeType;
  path: string;      // file path, with extension
  symbol: string | null;  // what others import
  typeOnly: boolean;
}

function nodeName(n: FlowNode): string {
  return String((n.data as { name?: string }).name ?? "").trim();
}

function targetOf(n: FlowNode): Target {
  const kind = n.type as FrontendNodeType;
  const name = nodeName(n);
  switch (kind) {
    case "component": return { node: n, kind, path: `components/${name}.tsx`, symbol: name, typeOnly: false };
    case "hook":      return { node: n, kind, path: `hooks/${name}.ts`, symbol: name, typeOnly: false };
    case "utility":   return { node: n, kind, path: `lib/${name}.ts`, symbol: name, typeOnly: false };
    case "type": {
      const d = n.data as unknown as TypeNodeData;
      return { node: n, kind, path: `types/${name}.ts`, symbol: name, typeOnly: d.kind !== "enum" };
    }
    case "page": {
      const r = parseRoute((n.data as unknown as PageNodeData).route);
      return { node: n, kind, path: "error" in r ? "" : `app/${r.clean ? r.clean + "/" : ""}page.tsx`, symbol: null, typeOnly: false };
    }
    case "layout": {
      const r = parseRoute((n.data as unknown as LayoutNodeData).route);
      return { node: n, kind, path: "error" in r ? "" : `app/${r.clean ? r.clean + "/" : ""}layout.tsx`, symbol: null, typeOnly: false };
    }
    case "api": {
      const r = parseRoute((n.data as unknown as ApiNodeData).route);
      return { node: n, kind, path: "error" in r ? "" : `app/api/${r.clean ? r.clean + "/" : ""}route.ts`, symbol: null, typeOnly: false };
    }
  }
}

function importLine(t: Target): string {
  const from = t.path.replace(/\.tsx?$/, "");
  return `import ${t.typeOnly ? "type " : ""}{ ${t.symbol} } from "@/${from}";`;
}

// ── validation ──────────────────────────────────────────────────────────────

function validateRows(rows: Row[], what: string, d: Diagnostics, opts: { needType?: boolean } = { needType: true }) {
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r.name.trim()) { d.errors.push(`A ${what} has no name.`); continue; }
    if (!isIdent(r.name)) d.errors.push(`"${r.name}" is not a valid ${what} name.`);
    if (seen.has(r.name)) d.errors.push(`Duplicate ${what} "${r.name}".`);
    seen.add(r.name);
    if (opts.needType !== false && !r.type.trim()) d.errors.push(`${what[0].toUpperCase()}${what.slice(1)} "${r.name}" has no type.`);
  }
}

function validateImports(imports: string | undefined, d: Diagnostics) {
  for (const l of cleanLines(imports ?? "")) {
    if (!/^import\s/.test(l)) d.errors.push(`Extra imports: "${l.slice(0, 40)}" is not an import line.`);
  }
}

// ── emitters ────────────────────────────────────────────────────────────────

interface Ctx {
  uses: Target[];            // valid, connected targets (sorted)
  byId: Map<string, FlowNode>;
  /** Connected components left out of the default JSX (needs function props a server parent cannot pass). */
  skipped: string[];
}

function importsFor(ctx: Ctx, data: { imports?: string }, code: string, force: string[] = []): string {
  const extra = data.imports ?? "";
  const lines = [
    ...reactImports(code, extra, force),
    ...ctx.uses.filter((t) => t.symbol).map(importLine),
    ...placeholderTypeImports(ctx),
    ...cleanLines(extra),
  ];
  return lines.length ? lines.join("\n") + "\n\n" : "";
}

/** Type nodes named in the required props of rendered child components (placeholders may need them). */
function placeholderTypeImports(ctx: Ctx): string[] {
  const have = new Set(ctx.uses.map((t) => t.symbol));
  const typeNodes = [...ctx.byId.values()].filter((n) => n.type === "type");
  const lines = new Set<string>();
  for (const t of ctx.uses) {
    if (t.kind !== "component") continue;
    const cd = t.node.data as unknown as ComponentNodeData;
    for (const p of cd.props) {
      if (p.optional || !p.type.trim()) continue;
      if (!/^(undefined as unknown as )/.test(placeholderFor(p.type))) continue;
      for (const tn of typeNodes) {
        const name = nodeName(tn);
        if (name && !have.has(name) && new RegExp(`\\b${name}\\b`).test(p.type)) {
          lines.add(importLine({ ...targetOf(tn), typeOnly: true }));
        }
      }
    }
  }
  return [...lines].sort();
}

const needsFunctionProp = (cd: ComponentNodeData) =>
  cd.props.some((p) => !p.optional && /=>/.test(p.type));

function childJsx(ctx: Ctx, parentClient: boolean): string[] {
  return ctx.uses
    .filter((t) => t.kind === "component")
    .filter((t) => {
      if (!parentClient && needsFunctionProp(t.node.data as unknown as ComponentNodeData)) {
        ctx.skipped.push(t.symbol ?? "");
        return false;
      }
      return true;
    })
    .map((t) => {
      const cd = t.node.data as unknown as ComponentNodeData;
      const attrs = cd.props
        .filter((p) => !p.optional && p.name && p.type.trim())
        .map((p) => ` ${p.name}=${PLACEHOLDER_SAFE_IN_ATTR(placeholderFor(p.type))}`)
        .join("");
      return `<${t.symbol}${attrs} />`;
    });
}

function stateDecls(rows: Row[]): string {
  return rows
    .map((r) => {
      const init = r.value?.trim() ? r.value.trim() : placeholderFor(r.type);
      return `const [${r.name}, set${cap(r.name)}] = useState<${r.type.trim()}>(${init});`;
    })
    .join("\n");
}

/** Event handlers and hook calls only work in client components. */
const needsClient = (code: string) => /\bon[A-Z][A-Za-z]*\s*=/.test(code) || /\buse[A-Z]\w*\s*[(<]/.test(code);

const hasHook = (ctx: Ctx) => ctx.uses.some((t) => t.kind === "hook");

function emitComponent(d: ComponentNodeData, ctx: Ctx): string {
  const name = d.name;
  const propRows = [...d.props];
  const fields = propRows.map(rowTs);
  if (d.hasChildren) fields.push("children?: ReactNode");
  const destructure = [...propRows.map((p) => p.name), ...(d.hasChildren ? ["children"] : [])];
  const explicitClient = d.client || d.state.length > 0 || hasHook(ctx) || needsClient(`${d.logic}\n${d.jsx}`);
  const jsx = d.jsx.trim()
    ? dedent(d.jsx)
    : (() => {
        const inner = [...(d.hasChildren ? ["{children}"] : []), ...childJsx(ctx, explicitClient)];
        return inner.length
          ? `<div>\n${indent(inner.join("\n"), 2)}\n</div>`
          : `<div>{/* ${name} */}</div>`;
      })();

  const body = [stateDecls(d.state), d.logic.trim() ? dedent(d.logic) : ""].filter(Boolean).join("\n\n");
  const client = d.client || d.state.length > 0 || hasHook(ctx) || needsClient(`${body}\n${jsx}`);
  const codeForScan = [fields.join(" "), body, jsx].join("\n");
  const head = `${client ? '"use client";\n\n' : ""}${importsFor(ctx, d, codeForScan, d.state.length ? ["useState"] : [])}`;
  const iface = fields.length ? `export interface ${name}Props {\n${fields.map((f) => `  ${f};`).join("\n")}\n}\n\n` : "";
  const sig = fields.length ? `{ ${destructure.join(", ")} }: ${name}Props` : "";
  return (
    `${head}${iface}export function ${name}(${sig}) {\n` +
    `${body ? indent(body, 2) + "\n\n" : ""}` +
    `  return (\n${indent(jsx, 4)}\n  );\n}\n`
  );
}

function emitPage(d: PageNodeData, ctx: Ctx): string {
  const r = parseRoute(d.route);
  const params = "error" in r ? [] : r.params;
  const explicitClient = d.client || d.state.length > 0 || hasHook(ctx) || needsClient(d.jsx);
  const jsx = d.jsx.trim()
    ? dedent(d.jsx)
    : (() => {
        const inner = [`<h1>${d.name}</h1>`, ...childJsx(ctx, explicitClient)];
        return `<main>\n${indent(inner.join("\n"), 2)}\n</main>`;
      })();

  const lines: string[] = [];
  const state = stateDecls(d.state);
  const client = d.client || d.state.length > 0 || hasHook(ctx) || needsClient(`${state}\n${jsx}`);
  if (params.length) {
    const names = params.map((p) => p.name).join(", ");
    lines.push(client ? `const { ${names} } = use(params);` : `const { ${names} } = await params;`);
  }
  if (state) lines.push(state);
  const body = lines.join("\n");
  const scan = [body, jsx].join("\n") + (params.length && client ? " use(" : "");
  const head = `${client ? '"use client";\n\n' : ""}${importsFor(ctx, d, scan, d.state.length ? ["useState"] : [])}`;
  const sig = params.length ? `{ params }: { params: Promise<${paramsType(params)}> }` : "";
  const asyncKw = params.length && !client ? "async " : "";
  return (
    `${head}export default ${asyncKw}function ${d.name}(${sig}) {\n` +
    `${body ? indent(body, 2) + "\n\n" : ""}` +
    `  return (\n${indent(jsx, 4)}\n  );\n}\n`
  );
}

function emitLayout(d: LayoutNodeData, ctx: Ctx): string {
  const root = !d.route.trim().replace(/^\/+|\/+$/g, "");
  const cls = d.className.replace(/["\\\n]/g, "").trim();
  const classAttr = cls ? ` className="${cls}"` : "";
  const meta = d.title.trim() || d.description.trim()
    ? `export const metadata: Metadata = {\n${[
        d.title.trim() ? `  title: ${q(d.title.trim())},` : "",
        d.description.trim() ? `  description: ${q(d.description.trim())},` : "",
      ].filter(Boolean).join("\n")}\n};\n\n`
    : "";
  const imports = [
    meta ? 'import type { Metadata } from "next";' : "",
    'import type { ReactNode } from "react";',
    ...ctx.uses.filter((t) => t.symbol).map(importLine),
    ...placeholderTypeImports(ctx),
  ].filter(Boolean).join("\n");
  const kids = childJsx(ctx, false);
  const inner = ["{children}", ...kids];
  const tree = root
    ? `<html lang="en">\n  <body${classAttr}>\n${indent(inner.join("\n"), 4)}\n  </body>\n</html>`
    : `<div${classAttr}>\n${indent(inner.join("\n"), 2)}\n</div>`;
  return `${imports}\n\n${meta}export default function ${d.name}({ children }: { children: ReactNode }) {\n  return (\n${indent(tree, 4)}\n  );\n}\n`;
}

function emitHook(d: HookNodeData, ctx: Ctx): string {
  const sig = d.params.map(rowTs).join(", ");
  const ret = d.returnType.trim() ? `: ${d.returnType.trim()}` : "";
  const body = d.body.trim()
    ? dedent(d.body)
    : d.returnType.trim() && d.returnType.trim() !== "void" ? `throw new Error("${d.name} is not implemented");` : "// TODO";
  return `${importsFor(ctx, d, `${sig} ${ret} ${body}`)}export function ${d.name}(${sig})${ret} {\n${indent(body, 2)}\n}\n`;
}

function emitUtility(d: UtilityNodeData, ctx: Ctx): string {
  const sig = d.params.map(rowTs).join(", ");
  let rt = d.returnType.trim();
  if (d.isAsync && rt && !/^Promise</.test(rt)) rt = `Promise<${rt}>`;
  const ret = rt ? `: ${rt}` : "";
  const inner = d.isAsync ? rt.replace(/^Promise<(.*)>$/, "$1") : rt;
  const body = d.body.trim()
    ? dedent(d.body)
    : inner && inner !== "void" ? `throw new Error("${d.name} is not implemented");` : "// TODO";
  return `${importsFor(ctx, d, `${sig} ${ret} ${body}`)}export ${d.isAsync ? "async " : ""}function ${d.name}(${sig})${ret} {\n${indent(body, 2)}\n}\n`;
}

function emitType(d: TypeNodeData, ctx: Ctx): string {
  const imports = ctx.uses.filter((t) => t.symbol).map(importLine);
  const head = imports.length ? imports.join("\n") + "\n\n" : "";
  if (d.kind === "interface") {
    const body = d.fields.length ? d.fields.map((f) => `  ${rowTs(f)};`).join("\n") + "\n" : "";
    return `${head}export interface ${d.name} {\n${body}}\n`;
  }
  if (d.kind === "type") return `${head}export type ${d.name} = ${d.alias.trim()};\n`;
  const members = d.fields.map((f) => `  ${f.name}${f.value?.trim() ? ` = ${f.value.trim()}` : ""},`).join("\n");
  return `${head}export enum ${d.name} {\n${members}${members ? "\n" : ""}}\n`;
}

const DEFAULT_API: Record<HttpMethod, string> = {
  GET: "return NextResponse.json({ ok: true });",
  POST: "const body: unknown = await request.json();\nreturn NextResponse.json({ received: body }, { status: 201 });",
  PUT: "const body: unknown = await request.json();\nreturn NextResponse.json({ updated: body });",
  PATCH: "const body: unknown = await request.json();\nreturn NextResponse.json({ updated: body });",
  DELETE: "return new NextResponse(null, { status: 204 });",
};

function emitApi(d: ApiNodeData, ctx: Ctx): string {
  const r = parseRoute(d.route);
  const params = "error" in r ? [] : r.params;
  const handlers = d.methods.map((m) => {
    const body = d.bodies[m]?.trim() ? dedent(d.bodies[m]!) : DEFAULT_API[m];
    const ctxArg = params.length ? `, { params }: { params: Promise<${paramsType(params)}> }` : "";
    const pre = params.length ? `const { ${params.map((p) => p.name).join(", ")} } = await params;\n` : "";
    return `export async function ${m}(request: NextRequest${ctxArg}) {\n${indent(pre + body, 2)}\n}\n`;
  });
  const imports = [
    'import { NextRequest, NextResponse } from "next/server";',
    ...ctx.uses.filter((t) => t.symbol).map(importLine),
    ...cleanLines(d.imports),
  ];
  return `${imports.join("\n")}\n\n${handlers.join("\n")}`;
}

// ── analysis + compile ──────────────────────────────────────────────────────

const empty = (): Diagnostics => ({ errors: [], warnings: [] });

export function compileToFiles(nodes: FlowNode[], edges: FlowEdge[] = []): CompiledFrontend {
  const files: Record<string, string> = {};
  const fileNode: Record<string, string> = {};
  const errors: string[] = [];
  const warnings: string[] = [];
  const byNode: Record<string, Diagnostics> = {};
  const diag = (n: FlowNode) => (byNode[n.id] ??= empty());
  for (const n of nodes) diag(n);

  if (nodes.length === 0) {
    warnings.push("Canvas is empty — add some nodes first.");
    return { files, fileNode, errors, warnings, byNode };
  }

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const targets = new Map(nodes.map((n) => [n.id, targetOf(n)]));

  // ── per-node checks
  for (const n of nodes) {
    const d = diag(n);
    const kind = n.type as FrontendNodeType;
    const name = nodeName(n);
    const data = n.data as Record<string, unknown>;

    if (kind !== "api") {
      if (!name) d.errors.push("Give it a name.");
      else if (!isIdent(name)) d.errors.push(`"${name}" is not a valid identifier.`);
      else if (["page", "layout", "component", "type"].includes(kind) && !isPascal(name))
        d.errors.push(`"${name}" should be PascalCase (e.g. ${cap(name.replace(/[^A-Za-z0-9]/g, "")) || "MyName"}).`);
      else if (kind === "hook" && !/^use[A-Z0-9]/.test(name)) d.errors.push(`Hook names start with "use" then a capital (e.g. use${cap(name)}).`);
    }
    if ("route" in data) {
      const r = parseRoute(String(data.route ?? ""));
      if ("error" in r) d.errors.push(r.error);
    }
    if ("imports" in data) validateImports(String(data.imports ?? ""), d);

    switch (kind) {
      case "page": {
        const dd = n.data as unknown as PageNodeData;
        validateRows(dd.state, "state variable", d);
        break;
      }
      case "component": {
        const dd = n.data as unknown as ComponentNodeData;
        validateRows(dd.props, "prop", d);
        validateRows(dd.state, "state variable", d);
        const all = [...dd.props, ...dd.state].map((r) => r.name);
        if (dd.hasChildren && all.includes("children")) d.errors.push('"children" is already a prop — turn off "Accepts children" or rename it.');
        const set = new Set<string>();
        for (const s of dd.state) {
          const setter = `set${cap(s.name)}`;
          if (set.has(s.name) || all.filter((x) => x === setter).length) d.errors.push(`State "${s.name}" clashes with "${setter}".`);
          set.add(s.name);
        }
        break;
      }
      case "hook": validateRows((n.data as unknown as HookNodeData).params, "parameter", d); break;
      case "utility": validateRows((n.data as unknown as UtilityNodeData).params, "parameter", d); break;
      case "type": {
        const dd = n.data as unknown as TypeNodeData;
        if (dd.kind === "interface") validateRows(dd.fields, "field", d);
        if (dd.kind === "enum") {
          validateRows(dd.fields, "member", d, { needType: false });
          let afterString = false;
          for (const f of dd.fields) {
            const v = f.value?.trim() ?? "";
            if (v && !/^-?\d+(\.\d+)?$/.test(v)) afterString = true;
            else if (!v && afterString) {
              d.errors.push(`Member "${f.name}" needs a value: it follows a non-numeric member.`);
              break;
            }
          }
          if (dd.fields.length === 0) d.warnings.push("An enum with no members.");
        }
        if (dd.kind === "type" && !dd.alias.trim()) d.errors.push("Write the type, e.g. \"a\" | \"b\".");
        break;
      }
      case "api": {
        const dd = n.data as unknown as ApiNodeData;
        if (dd.methods.length === 0) d.errors.push("Pick at least one HTTP method.");
        break;
      }
      case "layout": break;
    }
  }

  // ── edges
  const usesOf = new Map<string, Target[]>();
  for (const e of edges) {
    const from = byId.get(e.source);
    const to = byId.get(e.target);
    if (!from || !to) continue;
    if (!canConnect(from.type as FrontendNodeType, to.type as FrontendNodeType)) {
      diag(from).errors.push(`A ${KIND_WORD[from.type as FrontendNodeType]} cannot import a ${KIND_WORD[to.type as FrontendNodeType]}. Remove that connection.`);
      continue;
    }
    if (e.source === e.target) { diag(from).errors.push("A node cannot import itself."); continue; }
    const t = targets.get(to.id)!;
    const list = usesOf.get(from.id) ?? [];
    if (!list.some((x) => x.node.id === to.id)) list.push(t);
    usesOf.set(from.id, list);
  }
  for (const list of usesOf.values()) {
    list.sort((a, b) => a.node.position.y - b.node.position.y || a.node.position.x - b.node.position.x);
  }

  // cycles
  const color = new Map<string, 0 | 1 | 2>();
  const inCycle = new Set<string>();
  const visit = (id: string, stack: string[]) => {
    color.set(id, 1);
    for (const t of usesOf.get(id) ?? []) {
      const c = color.get(t.node.id) ?? 0;
      if (c === 1) stack.slice(stack.indexOf(t.node.id)).concat(t.node.id).forEach((x) => inCycle.add(x));
      else if (c === 0) visit(t.node.id, [...stack, t.node.id]);
    }
    color.set(id, 2);
  };
  for (const n of nodes) if (!color.get(n.id)) visit(n.id, [n.id]);
  for (const id of inCycle) diag(byId.get(id)!).errors.push("Circular import: these nodes import each other.");

  // ── duplicate files
  const seen = new Map<string, FlowNode>();
  const dirs = new Map<string, FlowNode>(); // app folder → page/api owner, for page vs route clash
  for (const n of nodes) {
    const t = targets.get(n.id)!;
    if (!t.path) continue;
    const other = seen.get(t.path);
    if (other) {
      diag(n).errors.push(`Duplicate file ${t.path} (also produced by another ${KIND_WORD[other.type as FrontendNodeType]} node).`);
      diag(other).errors.push(`Duplicate file ${t.path}.`);
      continue;
    }
    seen.set(t.path, n);
    if (t.kind === "page" || t.kind === "api") {
      const key = t.path.replace(/\/(page\.tsx|route\.ts)$/, "");
      const clash = dirs.get(key);
      if (clash && clash.type !== n.type) {
        diag(n).errors.push("A page and an API route cannot share the same folder.");
        diag(clash).errors.push("A page and an API route cannot share the same folder.");
      }
      dirs.set(key, n);
    }
  }

  // ── emit (skipping nodes with errors so output is always well-formed)
  for (const n of nodes) {
    const d = diag(n);
    const t = targets.get(n.id)!;
    if (d.errors.length || !t.path) continue;
    const ctx: Ctx = { uses: usesOf.get(n.id) ?? [], byId, skipped: [] };
    let code: string;
    switch (n.type as FrontendNodeType) {
      case "page": code = emitPage(n.data as unknown as PageNodeData, ctx); break;
      case "layout": code = emitLayout(n.data as unknown as LayoutNodeData, ctx); break;
      case "component": code = emitComponent(n.data as unknown as ComponentNodeData, ctx); break;
      case "hook": code = emitHook(n.data as unknown as HookNodeData, ctx); break;
      case "utility": code = emitUtility(n.data as unknown as UtilityNodeData, ctx); break;
      case "type": code = emitType(n.data as unknown as TypeNodeData, ctx); break;
      case "api": code = emitApi(n.data as unknown as ApiNodeData, ctx); break;
    }
    files[t.path] = code;
    fileNode[t.path] = n.id;
    if (ctx.skipped.length) d.warnings.push(`Not rendered automatically: ${ctx.skipped.join(", ")} needs function props a server component cannot pass. Render it inside a client component or write the JSX yourself.`);
  }

  // ── warnings
  const pages = nodes.filter((n) => n.type === "page");
  const layouts = nodes.filter((n) => n.type === "layout");
  const hasRoot = layouts.some((n) => {
    const r = parseRoute((n.data as unknown as LayoutNodeData).route);
    return !("error" in r) && r.clean === "";
  });
  if (!hasRoot && (pages.length > 0 || layouts.length > 0))
    warnings.push("No root layout — add a Layout node with an empty route (Next.js requires app/layout.tsx).");
  if (nodes.length > 0 && pages.length === 0 && nodes.some((n) => n.type !== "api"))
    warnings.push("No page yet — add a Page node so the app has something to render.");
  for (const n of nodes) {
    const kind = n.type as FrontendNodeType;
    const d = diag(n);
    const usedBy = edges.some((e) => e.target === n.id && byId.has(e.source));
    if (["component", "hook", "utility", "type"].includes(kind) && !usedBy && d.errors.length === 0)
      d.warnings.push(`Nothing imports this ${KIND_WORD[kind]} yet — connect a node that uses it.`);
  }
  for (const n of nodes) {
    const d = byNode[n.id];
    const label = nodeName(n) || (n.data as { route?: string }).route || n.type;
    for (const e of d.errors) errors.push(`${label}: ${e}`);
  }

  return { files, fileNode, errors, warnings, byNode };
}

/** The file a node writes, for display ("" while its name or route is invalid). */
export function nodeFilePath(n: FlowNode): string {
  const name = nodeName(n);
  if (["component", "hook", "utility", "type"].includes(n.type as string) && !isIdent(name)) return "";
  return targetOf(n).path;
}
