import type { FlowEdge, FlowNode } from "@/types/flow";
import { compileToAnchor, type AnchorIdl } from "./anchor-compiler";
import { importAnchor } from "./anchor-import";
import { toSnake as snake } from "./names";

export const MAX_IMPORT_BYTES = 1_000_000;

/** Cheap check used to decide whether pasted text is worth offering to import. */
export function looksLikeAnchor(text: string): boolean {
  if (text.length < 40 || text.length > MAX_IMPORT_BYTES) return false;
  return /#\[\s*program\s*\]/.test(text) && /\bpub\s+mod\s+\w+/.test(text) && /anchor_lang|anchor_spl|declare_id!/.test(text);
}

/** Blanks out comments and string/char literals (keeping line structure) so a plain scan can't be fooled by them. */
export function blank(src: string): string {
  let out = "";
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      while (i < n && src[i] !== "\n") i++;
    } else if (c === "/" && d === "*") {
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        if (src[i] === "/" && src[i + 1] === "*") {
          depth++;
          i += 2;
        } else if (src[i] === "*" && src[i + 1] === "/") {
          depth--;
          i += 2;
        } else {
          if (src[i] === "\n") out += "\n";
          i++;
        }
      }
    } else if (c === "r" && (d === '"' || d === "#") && /^r#*"/.test(src.slice(i, i + 12))) {
      const hashes = /^r(#*)"/.exec(src.slice(i, i + 12))![1].length;
      const end = src.indexOf('"' + "#".repeat(hashes), i + 2 + hashes);
      const stop = end === -1 ? n : end + 1 + hashes;
      for (; i < stop; i++) if (src[i] === "\n") out += "\n";
      out += '""';
    } else if (c === '"') {
      i++;
      while (i < n && src[i] !== '"') {
        if (src[i] === "\\") i++;
        if (src[i] === "\n") out += "\n";
        i++;
      }
      i++;
      out += '""';
    } else if (c === "'" && /^'(\\.|[^\\'])'/.test(src.slice(i, i + 4))) {
      i += /^'(\\.|[^\\'])'/.exec(src.slice(i, i + 4))![0].length;
      out += "' '";
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

function bodyAfter(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(open + 1, i);
  }
  return src.slice(open + 1);
}

export interface SourceFacts {
  instructions: string[];
  accounts: string[];
  events: string[];
  errors: string[];
}

/** An independent, deliberately simple reading of the Rust, used to check the importer didn't lose anything. */
export function scanSource(source: string): SourceFacts {
  const s = blank(source);
  const facts: SourceFacts = { instructions: [], accounts: [], events: [], errors: [] };
  const prog = /#\[\s*program\s*\]\s*(?:#\[[^\]]*\]\s*)*pub\s+mod\s+\w+\s*\{/.exec(s);
  if (prog) {
    const body = bodyAfter(s, prog.index + prog[0].length - 1);
    let depth = 0;
    let line = "";
    // Only functions at the top level of the module count; nested helpers don't.
    for (let i = 0; i < body.length; i++) {
      const c = body[i];
      if (c === "{") {
        if (depth === 0) {
          const m = /\bpub\s+fn\s+(\w+)/.exec(line);
          if (m) facts.instructions.push(m[1]);
        }
        depth++;
        if (depth === 1) line = "";
      } else if (c === "}") {
        depth--;
        if (depth === 0) line = "";
      } else if (depth === 0) line += c;
    }
  }
  const named = (attr: RegExp, into: string[]) => {
    for (const m of s.matchAll(attr)) into.push(m[1]);
  };
  named(/#\[\s*account(?:\s*\([^)]*\))?\s*\]\s*(?:#\[[^\]]*\]\s*)*pub\s+struct\s+(\w+)/g, facts.accounts);
  named(/#\[\s*event\s*\]\s*(?:#\[[^\]]*\]\s*)*pub\s+struct\s+(\w+)/g, facts.events);
  for (const m of s.matchAll(/#\[\s*error_code\s*\]\s*(?:#\[[^\]]*\]\s*)*pub\s+enum\s+\w+\s*\{/g)) {
    const body = bodyAfter(s, m.index! + m[0].length - 1);
    let depth = 0;
    let cur = "";
    const parts: string[] = [];
    for (const c of body) {
      if ("{([".includes(c)) depth++;
      else if ("})]".includes(c)) depth--;
      if (c === "," && depth === 0) {
        parts.push(cur);
        cur = "";
      } else cur += c;
    }
    parts.push(cur);
    for (const p of parts) {
      const v = /^\s*(?:#\[[^\]]*\]\s*)*(\w+)/.exec(p);
      if (v) facts.errors.push(v[1]);
    }
  }
  return facts;
}

export interface ImportCheck {
  label: string;
  ok: boolean;
  detail?: string;
}
export interface ImportVerification {
  verdict: "verified" | "differences";
  checks: ImportCheck[];
}

const setDiff = (a: string[], b: string[]) => {
  const bs = new Set(b);
  return a.filter((x) => !bs.has(x));
};

function compare(label: string, fromSource: string[], fromIdl: string[], norm: (s: string) => string = (s) => s): ImportCheck {
  const a = fromSource.map(norm);
  const b = fromIdl.map(norm);
  const missing = setDiff(a, b);
  const extra = setDiff(b, a);
  if (!missing.length && !extra.length && a.length === b.length) return { label: `${a.length} ${label}`, ok: true };
  const parts: string[] = [];
  if (missing.length) parts.push(`in your source but not in the nodes: ${missing.join(", ")}`);
  if (extra.length) parts.push(`in the nodes but not in your source: ${extra.join(", ")}`);
  if (!parts.length) parts.push(`${a.length} in your source, ${b.length} in the nodes (a name appears more than once)`);
  return { label: `${label} match`, ok: false, detail: parts.join("; ") };
}

/**
 * Checks an import without the Rust toolchain: (1) every instruction, account, event and error in the source
 * made it into the nodes, (2) the nodes generate Rust and an IDL without errors, (3) importing that generated
 * Rust again gives the same IDL, so editing and re-exporting won't drift.
 */
export function verifyImport(source: string, nodes: FlowNode[], edges: FlowEdge[]): ImportVerification {
  const checks: ImportCheck[] = [];
  const facts = scanSource(source);
  const first = compileToAnchor(nodes, edges);
  const idl: AnchorIdl | null = first.idl;

  if (first.errors.length) {
    checks.push({ label: "The nodes generate valid Rust", ok: false, detail: first.errors.slice(0, 3).join(" ") });
  } else {
    checks.push({ label: "The nodes generate valid Rust and an IDL", ok: true });
  }

  if (idl) {
    checks.push(compare("instructions", facts.instructions.map(snake), idl.instructions.map((i) => i.name)));
    checks.push(compare("data accounts", facts.accounts, idl.accounts.map((a) => a.name)));
    checks.push(compare("events", facts.events, idl.events.map((e) => e.name)));
    checks.push(compare("error codes", facts.errors, idl.errors.map((e) => e.name)));

    const again = importAnchor(first.rust);
    if (again.error) {
      checks.push({ label: "Generated Rust reads back", ok: false, detail: again.error });
    } else {
      const second = compileToAnchor(again.nodes, again.edges);
      const same = second.rust === first.rust && JSON.stringify(second.idl) === JSON.stringify(first.idl);
      checks.push(same ? { label: "Export and re-import give the same program", ok: true } : { label: "Export and re-import give the same program", ok: false, detail: "Re-importing the generated Rust produced a different program, so something is not round-tripping." });
    }
  }
  const kept = nodes.filter((n) => n.type === "sol-custom").length;
  if (kept) checks.push({ label: `${kept} block${kept === 1 ? "" : "s"} kept as Custom Rust (copied exactly, not understood by the nodes)`, ok: true });
  return { verdict: checks.every((c) => c.ok) ? "verified" : "differences", checks };
}
