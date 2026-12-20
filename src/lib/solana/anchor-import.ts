import type { FlowEdge, FlowNode, FlowNodeType } from "@/types/flow";
import type { SolFieldRow, SolInstrAccountRow, SolSeedRow } from "@/types/solana";
import { newAccountRow, solRowId } from "./defaults";
import { toPascal } from "./names";

/**
 * Reads Anchor Rust and turns it into Solana nodes. This is a structural reader, not a full Rust
 * parser: it understands the shapes Anchor programs are written in (program module, #[derive(Accounts)]
 * structs, #[account] / #[event] structs, #[error_code] enums). Anything else is kept verbatim in a
 * Custom Rust node so no code is silently lost.
 */

export interface SolanaImportResult {
  nodes: FlowNode[];
  edges: FlowEdge[];
  /** Things worth knowing about, e.g. "kept as custom Rust". */
  report: string[];
  error?: string;
}

/* ---------------- scanning helpers ---------------- */

/** Index just past a string / char / comment starting at i, or i if none starts there. */
function skipLiteral(s: string, i: number): number {
  const c = s[i];
  if (c === "/" && s[i + 1] === "/") {
    const e = s.indexOf("\n", i);
    return e < 0 ? s.length : e;
  }
  if (c === "/" && s[i + 1] === "*") {
    let depth = 1;
    let j = i + 2;
    while (j < s.length && depth > 0) {
      if (s[j] === "/" && s[j + 1] === "*") { depth++; j += 2; }
      else if (s[j] === "*" && s[j + 1] === "/") { depth--; j += 2; }
      else j++;
    }
    return j;
  }
  // raw strings r"..." r#"..."#  (also br)
  const raw = /^b?r(#*)"/.exec(s.slice(i, i + 12));
  if (raw && (i === 0 || !/[A-Za-z0-9_]/.test(s[i - 1]))) {
    const hashes = raw[1];
    const close = '"' + hashes;
    const e = s.indexOf(close, i + raw[0].length);
    return e < 0 ? s.length : e + close.length;
  }
  if (c === '"' || (c === "b" && s[i + 1] === '"' && (i === 0 || !/[A-Za-z0-9_]/.test(s[i - 1])))) {
    let j = c === '"' ? i + 1 : i + 2;
    while (j < s.length && s[j] !== '"') j += s[j] === "\\" ? 2 : 1;
    return j + 1;
  }
  if (c === "'") {
    const m = /^'(?:\\(?:x[0-9a-fA-F]{2}|u\{[0-9a-fA-F]+\}|.)|[^\\'])'/.exec(s.slice(i, i + 12));
    if (m) return i + m[0].length;
  }
  return i;
}

/** Index of the bracket that closes the one at `open`. */
function matching(s: string, open: number): number {
  const pairs: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
  const stack: string[] = [pairs[s[open]]];
  let i = open + 1;
  while (i < s.length) {
    const skipped = skipLiteral(s, i);
    if (skipped !== i) { i = skipped; continue; }
    const c = s[i];
    if (c === "(" || c === "[" || c === "{") stack.push(pairs[c]);
    else if (c === ")" || c === "]" || c === "}") {
      if (c !== stack[stack.length - 1]) return -1;
      stack.pop();
      if (stack.length === 0) return i;
    }
    i++;
  }
  return -1;
}

/** Undo Rust string escaping in one pass (so `\\\\n` stays a backslash followed by n). */
function unescapeRust(s: string): string {
  return s.replace(/\\(["\\nrt])/g, (_, c: string) => (c === "n" ? "\n" : c === "r" ? "\r" : c === "t" ? "\t" : c));
}

/** Splits at top-level commas. `angle` also treats <> as brackets (for types). */
function splitTop(s: string, angle: boolean): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  let i = 0;
  while (i < s.length) {
    const skipped = skipLiteral(s, i);
    if (skipped !== i) { i = skipped; continue; }
    const c = s[i];
    if (c === "(" || c === "[" || c === "{" || (angle && c === "<")) depth++;
    else if (c === ")" || c === "]" || c === "}" || (angle && c === ">" && s[i - 1] !== "-")) depth--;
    else if (c === "," && depth === 0) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
    i++;
  }
  if (s.slice(start).trim()) out.push(s.slice(start));
  return out.map((p) => p.trim()).filter(Boolean);
}

interface Item {
  attrs: string[];
  docs: string[];
  header: string;
  /** Text between the braces, or null for `;`-terminated items. */
  body: string | null;
  /** The whole item as written (docs + attributes + header + body). */
  raw: string;
}

function scanItems(src: string): Item[] {
  const items: Item[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    // whitespace and plain comments
    while (i < n) {
      if (/\s/.test(src[i])) i++;
      else if (src.startsWith("//") && !src.startsWith("///") && !src.startsWith("//!")) i = skipLiteral(src, i);
      else if (src.startsWith("/*")) i = skipLiteral(src, i);
      else if (src.startsWith("//!")) i = src.indexOf("\n", i) < 0 ? n : src.indexOf("\n", i);
      else break;
    }
    if (i >= n) break;
    const start = i;
    const docs: string[] = [];
    const attrs: string[] = [];
    for (;;) {
      while (i < n && /\s/.test(src[i])) i++;
      if (src.startsWith("///", i) && src[i + 3] !== "/") {
        const e = src.indexOf("\n", i);
        const line = src.slice(i + 3, e < 0 ? n : e);
        docs.push(line.startsWith(" ") ? line.slice(1) : line);
        i = e < 0 ? n : e;
      } else if (src.startsWith("#[", i) || src.startsWith("#![", i)) {
        const open = src.indexOf("[", i);
        const close = matching(src, open);
        if (close < 0) { i = n; break; }
        attrs.push(src.slice(open + 1, close).trim());
        i = close + 1;
      } else if (src.startsWith("//", i) || src.startsWith("/*", i)) {
        i = skipLiteral(src, i);
      } else break;
    }
    if (i >= n) break;
    // header up to `{` or `;`
    const hs = i;
    const isUseItem = /^(?:pub(?:\([^)]*\))?\s+)?use\s/.test(src.slice(hs, hs + 24));
    let depth = 0;
    let end = -1;
    let body: string | null = null;
    while (i < n) {
      const skipped = skipLiteral(src, i);
      if (skipped !== i) { i = skipped; continue; }
      const c = src[i];
      if (c === "(" || c === "[" || (isUseItem && c === "{")) depth++;
      else if (c === ")" || c === "]" || (isUseItem && c === "}")) depth--;
      else if (depth === 0 && c === ";") { end = i + 1; break; }
      else if (depth === 0 && c === "{") {
        const close = matching(src, i);
        if (close < 0) { end = n; body = src.slice(i + 1); break; }
        body = src.slice(i + 1, close);
        end = close + 1;
        break;
      }
      i++;
    }
    if (end < 0) end = n;
    const headerEnd = body !== null ? src.indexOf("{", hs) : end - 1;
    const header = src.slice(hs, Math.max(hs, headerEnd < 0 ? end : headerEnd)).trim();
    // trailing `;` after a macro like `declare_id!(...)` is part of header scan already
    items.push({ attrs, docs, header, body, raw: src.slice(start, end).trim() });
    i = end;
  }
  return items;
}

function dedent(text: string): string {
  const lines = text.replace(/\t/g, "    ").split("\n");
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const indents = lines.filter((l) => l.trim()).map((l) => /^ */.exec(l)![0].length);
  const m = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(Math.min(m, /^ */.exec(l)![0].length))).join("\n");
}

interface RawField {
  docs: string[];
  attrs: string[];
  name: string;
  type: string;
}

function scanFields(body: string): RawField[] | null {
  const out: RawField[] = [];
  for (const chunk of splitTop(body, true)) {
    const items: { docs: string[]; attrs: string[]; rest: string } = { docs: [], attrs: [], rest: "" };
    let i = 0;
    for (;;) {
      while (i < chunk.length && /\s/.test(chunk[i])) i++;
      if (chunk.startsWith("///", i)) {
        const e = chunk.indexOf("\n", i);
        const line = chunk.slice(i + 3, e < 0 ? chunk.length : e);
        items.docs.push(line.startsWith(" ") ? line.slice(1) : line);
        i = e < 0 ? chunk.length : e;
      } else if (chunk.startsWith("//", i) || chunk.startsWith("/*", i)) {
        i = skipLiteral(chunk, i);
      } else if (chunk.startsWith("#[", i)) {
        const open = chunk.indexOf("[", i);
        const close = matching(chunk, open);
        if (close < 0) return null;
        items.attrs.push(chunk.slice(open + 1, close).trim());
        i = close + 1;
      } else break;
    }
    items.rest = chunk.slice(i).trim().replace(/^pub(\([^)]*\))?\s+/, "");
    const m = /^(\w+)\s*:\s*([\s\S]+)$/.exec(items.rest);
    if (!m) return null;
    out.push({ docs: items.docs, attrs: items.attrs, name: m[1], type: m[2].trim().replace(/\s+/g, " ") });
  }
  return out;
}

/* ---------------- importer ---------------- */

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

interface PdaDef { seeds: SolSeedRow[]; key: string }

export function importAnchor(source: string): SolanaImportResult {
  const report: string[] = [];
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  let counter = 0;
  const mk = (type: FlowNodeType, data: Record<string, unknown>): FlowNode => {
    counter += 1;
    const node = { id: `imp-${type}-${counter}`, type, position: { x: 0, y: 0 }, data: { label: "", ...data } } as unknown as FlowNode;
    nodes.push(node);
    return node;
  };
  const link = (a: FlowNode, b: FlowNode) => edges.push({ id: `e-${a.id}-${b.id}`, source: a.id, target: b.id, style: { strokeWidth: 2 } });

  const items = scanItems(source);
  const progItem = items.find((it) => it.attrs.some((a) => a === "program") && /\bmod\b/.test(it.header));
  if (!progItem || progItem.body === null) {
    return { nodes: [], edges: [], report, error: "No #[program] module found. Paste an Anchor program (lib.rs)." };
  }
  const progName = /\bmod\s+(\w+)/.exec(progItem.header)?.[1] ?? "my_program";
  const idItem = items.find((it) => /^declare_id\s*!/.test(it.header));
  const programId = /"([1-9A-HJ-NP-Za-km-z]{32,44})"/.exec(idItem?.header ?? "")?.[1];
  if (!programId) report.push("No declare_id! found; using the default program ID.");
  const program = mk("sol-program", {
    label: "Program",
    name: progName,
    programId: programId ?? "Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS",
    ...(progItem.docs.length ? { docs: progItem.docs.join("\n") } : {}),
  });

  const hasAttr = (it: Item, name: string) => it.attrs.some((a) => a === name || a.startsWith(name + "("));
  const derives = (it: Item) => it.attrs.filter((a) => a.startsWith("derive(")).join(",");

  const customFile: string[] = [];
  const customModule: string[] = [];

  /* classify top-level items */
  const accountsStructs = new Map<string, Item>();
  const dataAccounts = new Map<string, Item>();
  for (const it of items) {
    if (it === progItem || it === idItem) continue;
    const name = /^(?:pub(?:\([^)]*\))?\s+)?struct\s+(\w+)/.exec(it.header)?.[1];
    if (name && /\bAccounts\b/.test(derives(it))) accountsStructs.set(name, it);
    else if (name && hasAttr(it, "account")) dataAccounts.set(name, it);
  }

  /* data accounts, types, events, errors */
  const accountNodes = new Map<string, FlowNode>();
  const fieldRows = (it: Item, forEvent = false): SolFieldRow[] | null => {
    const fields = scanFields(it.body ?? "");
    if (!fields) return null;
    return fields.map((f) => {
      const ml = f.attrs.map((a) => /^max_len\(([\s\S]*)\)$/.exec(a)?.[1]).find((x) => x !== undefined);
      return { id: solRowId(), name: f.name, type: f.type, ...(ml && !forEvent ? { maxLen: norm(ml) } : {}) };
    });
  };
  const tooManyAttrs = (it: Item, allowed: RegExp): string | null => {
    const bad = it.attrs.find((a) => !allowed.test(a));
    return bad ?? null;
  };

  for (const it of items) {
    if (it === progItem || it === idItem) continue;
    const isUse = /^use\s/.test(it.header) || /^pub\s+use\s/.test(it.header);
    const structName = /^(?:pub(?:\([^)]*\))?\s+)?struct\s+(\w+)(?:<[^>]*>)?\s*$/.exec(it.header)?.[1];
    const enumName = /^(?:pub(?:\([^)]*\))?\s+)?enum\s+(\w+)(?:<[^>]*>)?\s*$/.exec(it.header)?.[1];
    if (isUse) {
      if (/^use\s+anchor_lang::prelude::\*\s*;?$/.test(it.header) || /^use\s+anchor_spl::token::Token\s*;?$/.test(it.header)) continue;
      customFile.push(it.raw);
      continue;
    }
    if (structName && it.body !== null && accountsStructs.has(structName)) continue; // handled with its instruction
    if (structName && it.body !== null && hasAttr(it, "account") && !it.attrs.some((a) => /^account\(/.test(a))) {
      const rows = fieldRows(it);
      const extra = tooManyAttrs(it, /^(account|derive\([\s\S]*\)|doc[\s\S]*)$/);
      if (rows && !extra) {
        const node = mk("sol-account", { label: "Account", name: structName, fields: rows, ...(it.docs.length ? { docs: it.docs.join("\n") } : {}) });
        accountNodes.set(structName, node);
        link(program, node);
        continue;
      }
    }
    if (structName && it.body !== null && hasAttr(it, "event")) {
      const rows = fieldRows(it, true);
      if (rows) {
        link(program, mk("sol-event", { label: "Event", name: structName, fields: rows, ...(it.docs.length ? { docs: it.docs.join("\n") } : {}) }));
        continue;
      }
    }
    if (structName && it.body !== null && /AnchorSerialize/.test(derives(it)) && /AnchorDeserialize/.test(derives(it)) && !hasAttr(it, "account")) {
      const rows = fieldRows(it);
      if (rows) {
        link(program, mk("sol-type", { label: "Type", name: structName, fields: rows, ...(it.docs.length ? { docs: it.docs.join("\n") } : {}) }));
        continue;
      }
    }
    if (enumName && it.body !== null && hasAttr(it, "error_code")) {
      const offsetAttr = it.attrs.find((a) => a.startsWith("error_code("));
      if (!offsetAttr || /^error_code\(\s*offset\s*=\s*\d+\s*\)$/.test(offsetAttr)) {
        const variants = [];
        let ok = true;
        for (const chunk of splitTop(it.body, false)) {
          let msg = "";
          let rest = chunk;
          const m = /^#\[msg\(\s*"((?:[^"\\]|[\\][\s\S])*)"\s*\)\]\s*/.exec(rest);
          if (m) {
            msg = unescapeRust(m[1]);
            rest = rest.slice(m[0].length);
          }
          const name = /^(\w+)$/.exec(rest.trim())?.[1];
          if (!name) { ok = false; break; }
          variants.push({ id: solRowId(), name, msg });
        }
        if (ok) {
          link(program, mk("sol-error", { label: "Errors", name: enumName, variants, ...(it.docs.length ? { docs: it.docs.join("\n") } : {}) }));
          continue;
        }
      }
    }
    // anything else
    customFile.push(it.raw);
    report.push(`Kept as custom Rust: ${it.header.slice(0, 60)}${it.header.length > 60 ? "…" : ""}`);
  }

  /* instructions */
  const pdas = new Map<string, PdaDef>();
  const used = new Set<string>();
  const inCustom = new Set<string>(); // Accounts structs that went to Custom Rust, so they can't also be generated
  const sharedNoted = new Set<string>();
  const progItems = scanItems(progItem.body);
  for (const it of progItems) {
    const fnName = /^(?:pub(?:\([^)]*\))?\s+)?fn\s+(\w+)/.exec(it.header)?.[1];
    if (/^use\s/.test(it.header)) continue;
    if (!fnName || it.body === null) {
      customModule.push(it.raw);
      report.push(`Kept as custom Rust inside the program: ${it.header.slice(0, 50)}`);
      continue;
    }
    const keepCustom = (why: string, accountsItem?: Item) => {
      customModule.push(it.raw);
      if (accountsItem && !used.has(accountsItem.raw)) { customFile.push(accountsItem.raw); used.add(accountsItem.raw); inCustom.add(accountsItem.raw); }
      report.push(`Function "${fnName}" kept as custom Rust: ${why}`);
    };
    const open = it.header.indexOf("(");
    const close = open >= 0 ? matching(it.header + "{", open) : -1;
    if (open < 0 || close < 0) { keepCustom("couldn't read its parameters"); continue; }
    const params = splitTop(it.header.slice(open + 1, close), true);
    const ctxParam = params[0] ?? "";
    const ctxStruct = /^\w+\s*:\s*Context\s*<\s*(?:'\w+\s*,\s*)*(\w+)/.exec(ctxParam)?.[1];
    const ret = norm(it.header.slice(close + 1));
    if (!ctxStruct || !/^->\s*(?:anchor_lang::)?(?:Result<\s*\(\s*\)\s*>|Result)$/.test(ret)) { keepCustom("unusual signature"); continue; }
    const accItem = accountsStructs.get(ctxStruct);
    if (!accItem || accItem.body === null) { keepCustom(`its context struct ${ctxStruct} wasn't found`); continue; }
    if (inCustom.has(accItem.raw)) { keepCustom(`context ${ctxStruct} is kept as custom Rust for another instruction`, accItem); continue; }
    if (used.has(accItem.raw) && !sharedNoted.has(accItem.raw)) {
      sharedNoted.add(accItem.raw);
      report.push(`Context ${ctxStruct} is shared by several instructions. Each now has its own copy of those accounts (the program behaves the same).`);
    }

    const args: SolFieldRow[] = [];
    let argsOk = true;
    for (const p of params.slice(1)) {
      const m = /^(\w+)\s*:\s*([\s\S]+)$/.exec(p);
      if (!m) { argsOk = false; break; }
      args.push({ id: solRowId(), name: m[1], type: norm(m[2]) });
    }
    if (!argsOk) { keepCustom("unusual arguments", accItem); continue; }

    const fields = scanFields(accItem.body);
    if (!fields) { keepCustom("couldn't read its accounts", accItem); continue; }
    const argNames = new Set(args.map((a) => a.name));
    const rowNames = new Set(fields.map((f) => f.name));
    const rows: SolInstrAccountRow[] = [];
    const candidatePdas: [string, PdaDef][] = [];
    const rowSeeds = new Map<string, boolean>();
    let reason = "";
    for (const f of fields) {
      const row = newAccountRow({ name: f.name });
      const t = norm(f.type);
      let m: RegExpExecArray | null;
      if (/^Signer\s*<\s*'info\s*>$/.test(t)) row.kind = "signer";
      else if ((m = /^Account\s*<\s*'info\s*,\s*(\w+)\s*>$/.exec(t))) { row.kind = "account"; row.accountType = m[1]; }
      else if (/^(UncheckedAccount|AccountInfo)\s*<\s*'info\s*>$/.test(t)) row.kind = "unchecked";
      else if (/^Program\s*<\s*'info\s*,\s*System\s*>$/.test(t)) row.kind = "system_program";
      else if (/^Program\s*<\s*'info\s*,\s*Token\s*>$/.test(t)) row.kind = "token_program";
      else { reason = `account "${f.name}" has type ${t}`; break; }
      if (row.kind === "account" && !dataAccounts.has(row.accountType)) { reason = `${row.accountType} isn't an #[account] struct in this file`; break; }
      const check = f.docs.find((d) => /^CHECK:/i.test(d));
      if (check) row.check = check.replace(/^CHECK:\s*/i, "");
      let seeds: SolSeedRow[] | null = null;
      for (const a of f.attrs) {
        const am = /^account\(([\s\S]*)\)$/.exec(a);
        if (!am) { reason = `account "${f.name}" has attribute #[${a.slice(0, 30)}]`; break; }
        for (const part of splitTop(am[1], false)) {
          const kv = /^(\w+)\s*=\s*([\s\S]+)$/.exec(part);
          const key = kv ? kv[1] : part.trim();
          const val = kv ? kv[2].trim() : "";
          if (key === "init") row.init = true;
          else if (key === "mut") row.mut = true;
          else if (key === "payer") row.payer = val;
          else if (key === "space") row.space = norm(val) === norm(`8 + ${row.accountType}::INIT_SPACE`) ? "" : val;
          else if (key === "bump") { /* regenerated */ }
          else if (key === "has_one") row.hasOne = row.hasOne ? `${row.hasOne}, ${val}` : val;
          else if (key === "constraint") row.constraint = val;
          else if (key === "close") row.close = val;
          else if (key === "seeds") {
            const inner = /^\[([\s\S]*)\]$/.exec(val)?.[1];
            if (inner === undefined) { reason = `seeds of "${f.name}" aren't a list`; break; }
            const out: SolSeedRow[] = [];
            for (const raw of splitTop(inner, false)) {
              const s = raw.trim();
              let sm: RegExpExecArray | null;
              if ((sm = /^b"((?:[^"\\]|\\.)*)"(?:\.as_ref\(\))?$/.exec(s))) out.push({ id: solRowId(), kind: "const", value: unescapeRust(sm[1]) });
              else if ((sm = /^(\w+)\.key\(\)\.as_ref\(\)$/.exec(s)) && rowNames.has(sm[1])) out.push({ id: solRowId(), kind: "account", value: sm[1] });
              else if ((sm = /^(\w+)\.(?:to_le_bytes\(\)\.as_ref\(\)|as_ref\(\)|as_bytes\(\))$/.exec(s)) && argNames.has(sm[1])) out.push({ id: solRowId(), kind: "arg", value: sm[1] });
              else { reason = `seed ${s.slice(0, 40)} on "${f.name}" isn't supported`; break; }
            }
            if (reason) break;
            seeds = out;
          } else { reason = `account "${f.name}" uses "${key}"`; break; }
        }
        if (reason) break;
      }
      if (reason) break;
      rowSeeds.set(row.id, seeds !== null);
      if (seeds && row.kind === "account") {
        const key = JSON.stringify(seeds.map((s) => [s.kind, s.value]));
        const existing = pdas.get(row.accountType) ?? candidatePdas.find(([t]) => t === row.accountType)?.[1];
        if (existing && existing.key !== key) { reason = `${row.accountType} is derived with different seeds elsewhere`; break; }
        if (!existing) candidatePdas.push([row.accountType, { seeds, key }]);
      } else if (seeds) { reason = `"${f.name}" has seeds but isn't an Account`; break; }
      rows.push(row);
    }
    if (reason) { keepCustom(reason, accItem); continue; }

    // defaults to collapse: payer equal to the implicit payer
    const firstSigner = rows.find((r) => r.kind === "signer" && r.mut) ?? rows.find((r) => r.kind === "signer");
    for (const r of rows) if (r.init && r.payer === firstSigner?.name) r.payer = "";
    for (const [t, d] of candidatePdas) pdas.set(t, d);
    used.add(accItem.raw);

    // body: drop a final `Ok(())` (the compiler adds it back)
    let body = dedent(it.body);
    body = body.replace(/\n?[ \t]*Ok\(\(\)\)\s*$/, "").replace(/^Ok\(\(\)\)\s*$/, "");
    const node = mk("sol-instruction", {
      label: "Instruction", name: fnName, args, accounts: rows, body,
      ...(it.docs.length ? { docs: it.docs.join("\n") } : {}),
    });
    link(program, node);
    (node as unknown as { _rows: Map<string, boolean> })._rows = rowSeeds;
    if (/\bAccountInfo\b/.test(accItem.body)) report.push(`"${fnName}": AccountInfo was converted to UncheckedAccount.`);
  }

  // skipPda for rows of a PDA type that had no seeds; PDA nodes
  for (const node of nodes) {
    const rowSeeds = (node as unknown as { _rows?: Map<string, boolean> })._rows;
    if (!rowSeeds) continue;
    delete (node as unknown as { _rows?: unknown })._rows;
    for (const r of (node.data as unknown as { accounts: SolInstrAccountRow[] }).accounts) {
      if (r.kind === "account" && pdas.has(r.accountType) && !rowSeeds.get(r.id)) r.skipPda = true;
    }
  }
  for (const [type, def] of pdas) {
    const acct = accountNodes.get(type);
    if (!acct) continue;
    const pda = mk("sol-pda", { label: "PDA", seeds: def.seeds });
    link(acct, pda);
  }

  if (customModule.length) link(program, mk("sol-custom", { label: "Custom Rust", code: customModule.join("\n\n"), scope: "module" }));
  if (customFile.length) link(program, mk("sol-custom", { label: "Custom Rust", code: customFile.join("\n\n"), scope: "file" }));

  if (!nodes.some((n) => n.type === "sol-instruction") && report.length === 0) report.push("No instructions were found in the program module.");
  void toPascal;
  return { nodes, edges, report };
}
