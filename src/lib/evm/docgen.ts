import { parse } from "@solidity-parser/parser";

/**
 * Documentation from the Solidity source: a Markdown reference (functions, events, errors, who can call what) and a copy
 * of the source with NatSpec comments added where there are none. Existing NatSpec is kept and used in the reference.
 */

export interface AbiItem {
  type: string;
  name?: string;
  stateMutability?: string;
  inputs?: { name?: string; type: string }[];
}

export interface DocResult {
  markdown: string;
  annotatedSource: string;
  stats: { functions: number; events: number; errors: number; documented: number; added: number };
}

interface Tags {
  notice?: string;
  dev?: string;
  title?: string;
  params: Record<string, string>;
  returns: string[];
}

interface Param {
  name: string;
  type: string;
}
interface Member {
  kind: "function" | "constructor" | "event" | "error" | "modifier" | "receive" | "fallback";
  name: string;
  line: number;
  params: Param[];
  returns: Param[];
  visibility: string;
  mutability: string;
  modifiers: string[];
  emits: string[];
  reverts: string[];
  isOverride: boolean;
  tags: Tags | null;
}

type AstNode = Record<string, unknown> & { type: string; loc?: { start: { line: number; column: number }; end: { line: number } } };

const words = (s: string) =>
  s
    .replace(/^_+/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .toLowerCase()
    .trim();

/** Plain-language lines for functions every token or ownable contract has, so the generated text reads well. */
const KNOWN: Record<string, string> = {
  transfer: "Moves tokens from the caller to another account.",
  transferFrom: "Moves tokens from one account to another using the caller's allowance (or, for NFTs, as an approved operator).",
  approve: "Lets another account spend the caller's tokens (or a single NFT).",
  allowance: "Returns how much a spender may still spend for an owner.",
  balanceOf: "Returns how many tokens (or NFTs) an account holds.",
  totalSupply: "Returns the total number of tokens in existence.",
  mint: "Creates new tokens.",
  burn: "Destroys tokens.",
  burnFrom: "Destroys tokens from an account using the caller's allowance.",
  pause: "Stops transfers and other guarded actions until unpaused.",
  unpause: "Resumes normal operation after a pause.",
  owner: "Returns the current owner.",
  transferOwnership: "Hands ownership to a new account.",
  renounceOwnership: "Gives up ownership for good: owner-only functions can no longer be called.",
  withdraw: "Sends held funds out of the contract.",
  release: "Pays out what has vested so far.",
  claim: "Pays out a claim to the caller.",
  decimals: "Returns how many decimals the token uses.",
  name: "Returns the name.",
  symbol: "Returns the symbol.",
  supportsInterface: "Reports whether the contract implements an ERC-165 interface.",
  tokenURI: "Returns the metadata URI of a token.",
  ownerOf: "Returns the owner of an NFT.",
  setApprovalForAll: "Lets an operator manage all of the caller's NFTs.",
  royaltyInfo: "Returns who gets royalties on a sale and how much (ERC-2981).",
  permit: "Approves a spender with a signature instead of a transaction (ERC-2612).",
};
const sentence = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? "" : ".") : s);

function describeMember(m: Member): string | null {
  if (m.kind === "constructor") return "Sets the contract up when it is deployed.";
  if (m.kind === "receive") return "Accepts plain ETH transfers.";
  if (m.kind === "fallback") return "Runs when a call matches no function.";
  if (m.kind === "event") return `Emitted when ${words(m.name) || "something happens"}.`;
  if (m.kind === "error") return `Reverts with ${words(m.name) || "this error"}.`;
  if (KNOWN[m.name]) return KNOWN[m.name];
  const w = words(m.name);
  const first = w.split(" ")[0];
  const rest = w.split(" ").slice(1).join(" ");
  const read = m.mutability === "view" || m.mutability === "pure";
  if (/^(get|is|has|can|total|current|pending|available)$/.test(first) && read) return sentence(`Returns ${rest || first}`);
  if (first === "set" && rest) return sentence(`Sets ${rest}`);
  if (first === "update" && rest) return sentence(`Updates ${rest}`);
  if (first === "add" && rest) return sentence(`Adds ${rest}`);
  if (first === "remove" && rest) return sentence(`Removes ${rest}`);
  if (first === "create" && rest) return sentence(`Creates ${rest}`);
  if (read) return w.includes(" ") || m.params.length === 0 ? sentence(`Returns ${w}`) : null;
  return w.includes(" ") ? sentence(w) : null;
}
const NOT_YET = "*Not described yet. Add a `///` comment above it in the source.*";
/** A parameter name is only worth turning into a description when it says more than the name does. */
const paramText = (name: string) => (name && words(name).includes(" ") ? sentence(words(name)) : "");

function parseTags(raw: string): Tags {
  const tags: Tags = { params: {}, returns: [] };
  let cur: { tag: string; key?: string; text: string } | null = null;
  const flush = () => {
    if (!cur) return;
    const text = cur.text.replace(/\s+/g, " ").trim();
    if (cur.tag === "param" && cur.key) tags.params[cur.key] = text;
    else if (cur.tag === "return") tags.returns.push(text);
    else if (cur.tag === "notice" || cur.tag === "dev" || cur.tag === "title") tags[cur.tag] = text;
    cur = null;
  };
  for (const line of raw.split("\n")) {
    const l = line.replace(/^\s*\*?\s?/, "").trimEnd();
    const m = l.match(/^@(\w+)\s*(.*)$/);
    if (m) {
      flush();
      if (m[1] === "param") {
        const pm = m[2].match(/^(\S+)\s*(.*)$/);
        cur = { tag: "param", key: pm?.[1] ?? "", text: pm?.[2] ?? "" };
      } else cur = { tag: m[1], text: m[2] };
    } else if (cur) cur.text += " " + l;
    else if (l) cur = { tag: "notice", text: l };
  }
  flush();
  return tags;
}

function params(list: unknown): Param[] {
  return ((list as { name?: string | null; typeName?: AstNode }[] | undefined) ?? []).map((p) => ({ name: p.name ?? "", type: typeText(p.typeName) }));
}
function typeText(t: AstNode | undefined | null): string {
  if (!t) return "";
  switch (t.type) {
    case "ElementaryTypeName":
      return String(t.name);
    case "UserDefinedTypeName":
      return String(t.namePath);
    case "ArrayTypeName":
      return `${typeText(t.baseTypeName as AstNode)}[${t.length ? "…" : ""}]`;
    case "Mapping":
      return `mapping(${typeText(t.keyType as AstNode)} => ${typeText(t.valueType as AstNode)})`;
    default:
      return String(t.type);
  }
}

function collect(source: string, contractName: string) {
  const ast = parse(source, { loc: true, range: true, comments: true, tolerant: true }) as unknown as { children: AstNode[]; comments?: { type: string; value: string; loc: { start: { line: number }; end: { line: number } } }[] };
  const comments = ast.comments ?? [];
  const contract = ast.children.find((n) => n.type === "ContractDefinition" && n.name === contractName) as (AstNode & { subNodes: AstNode[]; baseContracts: { baseName: { namePath: string } }[]; kind: string }) | undefined;
  if (!contract) return null;

  const natspecFor = (line: number): { tags: Tags; firstLine: number } | null => {
    // the doc block ends on the line just above the member
    const above = comments.filter((c) => c.loc.end.line === line - 1 && ((c.type === "LineComment" && c.value.startsWith("/")) || (c.type === "BlockComment" && c.value.startsWith("*"))));
    if (!above.length) return null;
    const last = above[0];
    if (last.type === "BlockComment") return { tags: parseTags(last.value.slice(1)), firstLine: last.loc.start.line };
    const lines: string[] = [last.value.slice(1)];
    let first = last.loc.start.line;
    for (let l = last.loc.start.line - 1; l > 0; l--) {
      const c = comments.find((x) => x.type === "LineComment" && x.loc.start.line === l && x.value.startsWith("/"));
      if (!c) break;
      lines.unshift(c.value.slice(1));
      first = l;
    }
    return { tags: parseTags(lines.join("\n")), firstLine: first };
  };

  const walk = (n: unknown, out: { emits: string[]; reverts: string[] }) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((x) => walk(x, out));
    const o = n as AstNode & { eventCall?: { expression?: { name?: string } }; revertCall?: { expression?: { name?: string } } };
    if (o.type === "EmitStatement" && o.eventCall?.expression?.name) out.emits.push(o.eventCall.expression.name);
    if (o.type === "RevertStatement" && o.revertCall?.expression?.name) out.reverts.push(o.revertCall.expression.name);
    for (const k of Object.keys(o)) if (k !== "loc" && k !== "range") walk(o[k], out);
  };

  const members: Member[] = [];
  const stateVars: { name: string; type: string; visibility: string; constant: boolean; notice?: string }[] = [];
  for (const s of contract.subNodes) {
    if (s.type === "StateVariableDeclaration") {
      for (const v of (s.variables as AstNode[]) ?? []) {
        const vis = String(v.visibility ?? "internal");
        if (vis === "public") stateVars.push({ name: String(v.name), type: typeText(v.typeName as AstNode), visibility: vis, constant: Boolean(v.isDeclaredConst) || Boolean(v.isImmutable), notice: natspecFor(s.loc?.start.line ?? 0)?.tags.notice });
      }
      continue;
    }
    const line = s.loc?.start.line ?? 0;
    const doc = natspecFor(line);
    const base = { line, tags: doc?.tags ?? null, docStart: doc?.firstLine };
    if (s.type === "FunctionDefinition") {
      const isCtor = Boolean(s.isConstructor);
      const kind: Member["kind"] = isCtor ? "constructor" : s.isReceiveEther ? "receive" : s.isFallback ? "fallback" : "function";
      const found = { emits: [] as string[], reverts: [] as string[] };
      walk(s.body, found);
      members.push({
        ...base,
        kind,
        name: isCtor ? "constructor" : String(s.name ?? kind),
        params: params(s.parameters),
        returns: params(s.returnParameters),
        visibility: String(s.visibility ?? "public"),
        mutability: String(s.stateMutability ?? "nonpayable"),
        modifiers: ((s.modifiers as { name: string }[]) ?? []).map((m) => m.name).filter((m) => m !== "override"),
        emits: [...new Set(found.emits)],
        reverts: [...new Set(found.reverts)],
        isOverride: Boolean(s.override),
      });
    } else if (s.type === "EventDefinition") {
      members.push({ ...base, kind: "event", name: String(s.name), params: params(s.parameters), returns: [], visibility: "", mutability: "", modifiers: [], emits: [], reverts: [], isOverride: false });
    } else if (s.type === "CustomErrorDefinition") {
      members.push({ ...base, kind: "error", name: String(s.name), params: params(s.parameters), returns: [], visibility: "", mutability: "", modifiers: [], emits: [], reverts: [], isOverride: false });
    }
  }
  const header = natspecFor(contract.loc?.start.line ?? 0);
  const bases = (contract.baseContracts ?? []).map((b) => b.baseName.namePath);
  return { members, stateVars, bases, header: header?.tags ?? null, headerLine: contract.loc?.start.line ?? 0, kind: contract.kind };
}

const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
const sig = (m: Member) => `${m.name}(${m.params.map((p) => `${p.type}${p.name ? " " + p.name : ""}`).join(", ")})`;

/** NatSpec lines for a member without any. Only @param/@return names that exist (solc rejects others). */
function stubLines(m: Member): string[] {
  const out = [`/// @notice ${describeMember(m) ?? `TODO: describe ${m.name}.`}`];
  for (const p of m.params) if (p.name) out.push(`/// @param ${p.name} ${paramText(p.name) || "TODO"}`);
  if (m.kind === "function") m.returns.forEach((r) => out.push(`/// @return ${r.name ? r.name + " " : ""}${(r.name && paramText(r.name)) || "TODO"}`));
  return out;
}

export function generateDocs(input: { source: string; contractName: string; abi?: AbiItem[] }): DocResult | null {
  const { source, contractName, abi } = input;
  let info: ReturnType<typeof collect>;
  try {
    info = collect(source, contractName);
  } catch {
    return null;
  }
  if (!info) return null;
  const { members, stateVars, bases, header } = info;
  const fns = members.filter((m) => m.kind === "function" && m.visibility !== "internal" && m.visibility !== "private");
  const writes = fns.filter((m) => m.mutability !== "view" && m.mutability !== "pure");
  const reads = fns.filter((m) => m.mutability === "view" || m.mutability === "pure");
  const events = members.filter((m) => m.kind === "event");
  const errors = members.filter((m) => m.kind === "error");
  const ctor = members.find((m) => m.kind === "constructor");
  const special = members.filter((m) => m.kind === "receive" || m.kind === "fallback");

  const text = (m: Member) => m.tags?.notice ?? m.tags?.dev ?? describeMember(m) ?? NOT_YET;
  const paramNotes = (m: Member) => {
    const notes = m.params.filter((p) => m.tags?.params[p.name]).map((p) => `${p.name}: ${m.tags!.params[p.name]}`);
    return notes.length ? ` (${esc(notes.join("; "))})` : "";
  };
  const documented = [...fns, ...events, ...errors].filter((m) => m.tags?.notice || m.tags?.dev).length;

  const L: string[] = [];
  L.push(`# ${contractName}`, "");
  L.push(header?.title ? `**${header.title}**` : "", header?.notice ?? header?.dev ?? "");
  const pragma = source.match(/pragma\s+solidity\s+([^;]+);/)?.[1];
  const meta = [pragma ? `Solidity \`${pragma.trim()}\`` : "", bases.length ? `inherits ${bases.map((b) => `\`${b}\``).join(", ")}` : ""].filter(Boolean);
  if (meta.length) L.push("", meta.join(" · "));
  L.push("");

  const guards = new Map<string, Member[]>();
  for (const f of writes) for (const mod of f.modifiers) guards.set(mod, [...(guards.get(mod) ?? []), f]);
  L.push("## At a glance", "", `- ${writes.length} state-changing function${writes.length === 1 ? "" : "s"}, ${reads.length} read-only`, `- ${events.length} event${events.length === 1 ? "" : "s"}, ${errors.length} custom error${errors.length === 1 ? "" : "s"}`);
  const payable = writes.filter((f) => f.mutability === "payable");
  if (payable.length) L.push(`- Accepts ETH: ${payable.map((f) => `\`${f.name}\``).join(", ")}${special.some((s) => s.kind === "receive") ? ", plus plain transfers" : ""}`);
  if (guards.size) L.push(`- Restricted: ${[...guards.entries()].map(([g, f]) => `${f.map((x) => `\`${x.name}\``).join(", ")} (\`${g}\`)`).join("; ")}`);
  L.push("");

  if (ctor) {
    L.push("## Constructor", "", text(ctor), "");
    if (ctor.params.length) {
      L.push("| Parameter | Type | Description |", "| --- | --- | --- |");
      for (const p of ctor.params) L.push(`| \`${p.name}\` | \`${p.type}\` | ${esc(ctor.tags?.params[p.name] ?? paramText(p.name))} |`);
      L.push("");
    }
  }

  if (stateVars.length) {
    L.push("## Public variables", "", "Each has a free getter function.", "", "| Name | Type | Description |", "| --- | --- | --- |");
    for (const v of stateVars) L.push(`| \`${v.name}\` | \`${v.type}\` | ${esc(v.notice ?? "")}${v.constant ? " (fixed at deployment)" : ""} |`);
    L.push("");
  }

  const fnSection = (title: string, list: Member[]) => {
    if (!list.length) return;
    L.push(`## ${title}`, "");
    for (const f of list) {
      L.push(`### \`${sig(f)}\``, "");
      L.push(text(f), "");
      if (f.tags?.dev && f.tags.notice) L.push(f.tags.dev, "");
      const facts = [`${f.visibility}`, f.mutability !== "nonpayable" ? f.mutability : "", f.modifiers.length ? `guarded by ${f.modifiers.map((m) => `\`${m}\``).join(", ")}` : "", f.isOverride ? "overrides" : ""].filter(Boolean);
      L.push(`*${facts.join(" · ")}*`, "");
      if (f.params.length) {
        L.push("| Parameter | Type | Description |", "| --- | --- | --- |");
        for (const p of f.params) L.push(`| \`${p.name || "_"}\` | \`${p.type}\` | ${esc(f.tags?.params[p.name] ?? paramText(p.name))} |`);
        L.push("");
      }
      if (f.returns.length) L.push(`**Returns:** ${f.returns.map((r, i) => `\`${r.type}${r.name ? " " + r.name : ""}\`${f.tags?.returns[i] ? ` ${esc(f.tags.returns[i].replace(new RegExp("^" + r.name + "\\s*"), ""))}` : ""}`).join("; ")}`, "");
      if (f.emits.length) L.push(`**Emits:** ${f.emits.map((e) => `\`${e}\``).join(", ")}`, "");
      if (f.reverts.length) L.push(`**Can revert with:** ${f.reverts.map((e) => `\`${e}\``).join(", ")}`, "");
    }
  };
  fnSection("State-changing functions", writes);
  fnSection("Read-only functions", reads);

  if (abi) {
    const own = new Set([...fns.map((f) => f.name), ...stateVars.map((v) => v.name)]);
    const ownEv = new Set(events.map((e) => e.name));
    const inherited = abi.filter((e) => e.type === "function" && e.name && !own.has(e.name));
    const inheritedEv = abi.filter((e) => e.type === "event" && e.name && !ownEv.has(e.name));
    if (inherited.length || inheritedEv.length) {
      L.push(`## Inherited${bases.length ? ` from ${bases.map((b) => `\`${b}\``).join(", ")}` : ""}`, "");
      if (inherited.length) {
        L.push("| Function | Type | Description |", "| --- | --- | --- |");
        for (const e of inherited) {
          const m: Member = { kind: "function", name: e.name!, line: 0, params: [], returns: [], visibility: "public", mutability: e.stateMutability ?? "nonpayable", modifiers: [], emits: [], reverts: [], isOverride: false, tags: null };
          const read = e.stateMutability === "view" || e.stateMutability === "pure";
          L.push(`| \`${e.name}(${(e.inputs ?? []).map((i) => i.type).join(",")})\` | ${read ? "read" : e.stateMutability === "payable" ? "write, payable" : "write"} | ${esc(describeMember(m) ?? "")} |`);
        }
        L.push("");
      }
      if (inheritedEv.length) L.push(`Events: ${inheritedEv.map((e) => `\`${e.name}\``).join(", ")}`, "");
    }
  }

  if (events.length) {
    L.push("## Events", "", "| Event | Parameters | Description |", "| --- | --- | --- |");
    for (const e of events) L.push(`| \`${e.name}\` | ${e.params.length ? e.params.map((p) => `\`${p.type} ${p.name}\``.trim()).join(", ") : "none"} | ${esc(text(e))}${paramNotes(e)} |`);
    L.push("");
  }
  if (errors.length) {
    L.push("## Errors", "", "| Error | Parameters | Meaning |", "| --- | --- | --- |");
    for (const e of errors) L.push(`| \`${e.name}\` | ${e.params.length ? e.params.map((p) => `\`${p.type} ${p.name}\``.trim()).join(", ") : "none"} | ${esc(text(e))}${paramNotes(e)} |`);
    L.push("");
  }
  L.push("---", "", "*Generated by Flava from the contract source. Descriptions come from your NatSpec where you wrote it and from the function names where you did not: check them before publishing.*", "");

  /* ---- annotated source ---- */
  const lines = source.split("\n");
  let added = 0;
  const todo = members.filter((m) => !m.tags && m.line > 0 && (m.kind === "function" || m.kind === "constructor" || m.kind === "event" || m.kind === "error"));
  for (const m of [...todo].sort((a, b) => b.line - a.line)) {
    const indent = lines[m.line - 1].match(/^\s*/)?.[0] ?? "";
    lines.splice(m.line - 1, 0, ...stubLines(m).map((l) => indent + l));
    added++;
  }
  if (!header && info.headerLine > 0 && info.kind === "contract") {
    const at = info.headerLine - 1;
    const indent = lines[at].match(/^\s*/)?.[0] ?? "";
    lines.splice(at, 0, `${indent}/// @title ${contractName}`, `${indent}/// @notice ${sentence(words(contractName))}`.replace(/\.$/, ""));
    added++;
  }
  return {
    markdown: L.filter((l, i, a) => !(l === "" && a[i - 1] === "" )).join("\n"),
    annotatedSource: lines.join("\n"),
    stats: { functions: fns.length, events: events.length, errors: errors.length, documented, added },
  };
}
