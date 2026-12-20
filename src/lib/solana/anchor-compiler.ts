import { sha256, toBytes } from "viem";
import type { FlowEdge, FlowNode } from "@/types/flow";
import type {
  SolAccountNodeData,
  SolCustomNodeData,
  SolErrorNodeData,
  SolEventNodeData,
  SolFieldRow,
  SolInstrAccountRow,
  SolInstructionNodeData,
  SolPdaNodeData,
  SolProgramNodeData,
  SolTypeNodeData,
} from "@/types/solana";
import { base58Decode } from "@/server/base58";
import { isIdent, isPascalCase, isRustKeyword, isSnakeCase, rustEscape, toPascal, toSnake } from "./names";
import {
  maxLenCount,
  parseMaxLens,
  parseRustType,
  sizeOfFields,
  toIdlType,
  type IdlType,
  type RType,
} from "./rust-types";

export const ANCHOR_VERSION = "0.31.1";
export const SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";
export const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

/* ---------------- result types ---------------- */

export interface IdlAccountItem {
  name: string;
  writable?: boolean;
  signer?: boolean;
  address?: string;
  pda?: { seeds: ({ kind: "const"; value: number[] } | { kind: "account"; path: string } | { kind: "arg"; path: string })[] };
}

export interface AnchorIdl {
  address: string;
  metadata: { name: string; version: string; spec: string; description: string };
  instructions: {
    name: string;
    discriminator: number[];
    accounts: IdlAccountItem[];
    args: { name: string; type: IdlType }[];
  }[];
  accounts: { name: string; discriminator: number[] }[];
  events: { name: string; discriminator: number[] }[];
  errors: { code: number; name: string; msg?: string }[];
  types: { name: string; type: { kind: "struct"; fields: { name: string; type: IdlType }[] } }[];
}

export interface NodeIssues {
  errors: string[];
  warnings: string[];
}

export interface AnchorResult {
  rust: string;
  idl: AnchorIdl | null;
  programName: string;
  programId: string;
  /** Distinct anchor-spl needs, for Cargo.toml. */
  usesSpl: boolean;
  errors: string[];
  warnings: string[];
  /** Per-node messages so the canvas can badge the node. */
  issues: Record<string, NodeIssues>;
  /** Account sizes in bytes including the 8-byte discriminator, by account name. */
  accountSizes: Record<string, number>;
  summary: { instructions: number; accounts: number; events: number; errors: number };
}

export function discriminator(preimage: string): number[] {
  return Array.from(sha256(toBytes(preimage), "bytes").slice(0, 8));
}

export const DEFAULT_PROGRAM_ID = "Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS";

/* ---------------- compile ---------------- */

type Typed<T> = { node: FlowNode; d: T };

export function compileToAnchor(nodes: FlowNode[], edges: FlowEdge[], opts: { target?: string | null } = {}): AnchorResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const issues: Record<string, NodeIssues> = {};
  const err = (n: FlowNode | null, msg: string) => {
    errors.push(msg);
    if (n) (issues[n.id] ??= { errors: [], warnings: [] }).errors.push(msg);
  };
  const warn = (n: FlowNode | null, msg: string) => {
    warnings.push(msg);
    if (n) (issues[n.id] ??= { errors: [], warnings: [] }).warnings.push(msg);
  };

  const empty = (programName = "program"): AnchorResult => ({
    rust: "",
    idl: null,
    programName,
    programId: DEFAULT_PROGRAM_ID,
    usesSpl: false,
    errors,
    warnings,
    issues,
    accountSizes: {},
    summary: { instructions: 0, accounts: 0, events: 0, errors: 0 },
  });

  const solNodes = nodes.filter((n) => typeof n.type === "string" && n.type.startsWith("sol-"));
  const programs: Typed<SolProgramNodeData>[] = solNodes.filter((n) => n.type === "sol-program").map((n) => ({ node: n, d: n.data as unknown as SolProgramNodeData }));
  if (programs.length === 0) {
    if (solNodes.length > 0) errors.push("Add a Program node and connect your instructions and accounts to it.");
    return empty();
  }
  const programNode = (opts.target && programs.find((p) => p.d.name === opts.target)) || programs[0];
  const program = programNode.d;
  if (programs.length > 1) {
    warn(null, `There are ${programs.length} Program nodes; only "${program.name}" is generated. Use one flow per program.`);
  }
  const pNode = programNode.node;

  // Program checks
  if (!isIdent(program.name) || !isSnakeCase(program.name) || isRustKeyword(program.name)) {
    err(pNode, `Program name "${program.name}" must be snake_case (letters, digits, underscores), e.g. my_program.`);
  }
  const idBytes = base58Decode(program.programId.trim());
  if (!idBytes || idBytes.length !== 32) err(pNode, "Program ID must be a valid base58 Solana address (32 bytes).");

  // Members: nodes wired from the program
  const memberIds = new Set(edges.filter((e) => e.source === pNode.id).map((e) => e.target));
  const members = nodes.filter((n) => memberIds.has(n.id));
  const byType = <T,>(t: string) => members.filter((n) => n.type === t).map((n) => ({ node: n, d: n.data as unknown as T }));
  const instructions = byType<SolInstructionNodeData>("sol-instruction");
  const accounts = byType<SolAccountNodeData>("sol-account");
  const types = byType<SolTypeNodeData>("sol-type");
  const events = byType<SolEventNodeData>("sol-event");
  const errorEnums = byType<SolErrorNodeData>("sol-error");
  const customs = byType<SolCustomNodeData>("sol-custom");

  for (const n of solNodes) {
    if (n.type === "sol-program" || n.type === "sol-pda") continue;
    if (!memberIds.has(n.id)) {
      // PDA nodes hang off accounts; everything else must hang off the program.
      warn(n, `"${(n.data as { name?: string; label?: string }).name ?? (n.data as { label?: string }).label}" isn't connected to the Program, so it is left out.`);
    }
  }
  if (instructions.length === 0) warn(pNode, "The program has no instructions yet.");

  // Name registry for types
  const typeNames = new Map<string, FlowNode>();
  const claim = (n: FlowNode, name: string, what: string) => {
    if (!isIdent(name) || isRustKeyword(name)) {
      err(n, `${what} name "${name}" isn't a valid Rust identifier.`);
      return;
    }
    if (!isPascalCase(name)) warn(n, `${what} name "${name}" should be PascalCase (e.g. ${toPascal(toSnake(name)) || "MyName"}).`);
    if (typeNames.has(name)) err(n, `Two nodes are named "${name}". Type names must be unique.`);
    else typeNames.set(name, n);
  };
  for (const a of accounts) claim(a.node, a.d.name, "Account");
  for (const t of types) claim(t.node, t.d.name, "Type");
  for (const e of events) claim(e.node, e.d.name, "Event");
  for (const e of errorEnums) claim(e.node, e.d.name, "Error");
  const ctxNames = new Map<string, FlowNode>();
  for (const i of instructions) {
    if (!isIdent(i.d.name) || !isSnakeCase(i.d.name) || isRustKeyword(i.d.name)) {
      err(i.node, `Instruction name "${i.d.name}" must be snake_case, e.g. initialize_counter.`);
      continue;
    }
    if (i.d.name === program.name) err(i.node, `Instruction "${i.d.name}" has the same name as the program module.`);
    const ctx = toPascal(i.d.name);
    if (ctxNames.has(i.d.name)) err(i.node, `Two instructions are named "${i.d.name}".`);
    ctxNames.set(i.d.name, i.node);
    if (typeNames.has(ctx)) err(i.node, `Instruction "${i.d.name}" generates a context struct "${ctx}" that clashes with a node of the same name.`);
  }

  const fieldsByName = new Map<string, SolFieldRow[]>();
  for (const a of accounts) fieldsByName.set(a.d.name, a.d.fields);
  for (const t of types) fieldsByName.set(t.d.name, t.d.fields);
  const sizeCtx = { fieldsOf: (n: string) => fieldsByName.get(n) };

  const rtypeCache = new Map<string, RType>();
  /** Parses a field type, reporting problems on the node. */
  const checkField = (n: FlowNode, owner: string, f: SolFieldRow, needsLen: boolean): RType | null => {
    if (!isIdent(f.name) || isRustKeyword(f.name)) {
      err(n, `${owner}: "${f.name || "(blank)"}" isn't a valid field name.`);
      return null;
    }
    if (!isSnakeCase(f.name)) warn(n, `${owner}: field "${f.name}" should be snake_case.`);
    const p = parseRustType(f.type);
    if (!p.ok) {
      err(n, `${owner}.${f.name}: ${p.error}`);
      return null;
    }
    rtypeCache.set(f.id, p.type);
    const walk = (t: RType): void => {
      if (t.k === "defined") {
        if (!typeNames.has(t.n) || events.some((e) => e.d.name === t.n) || errorEnums.some((e) => e.d.name === t.n)) {
          err(n, `${owner}.${f.name}: type "${t.n}" isn't defined. Add a Type or Account node named "${t.n}".`);
        }
      } else if (t.k === "vec" || t.k === "option" || t.k === "array") walk(t.t);
    };
    walk(p.type);
    if (needsLen) {
      const lens = parseMaxLens(f.maxLen);
      const need = maxLenCount(p.type);
      if (!lens) err(n, `${owner}.${f.name}: max length must be numbers like "32" or "4, 20".`);
      else if (lens.length < need) err(n, `${owner}.${f.name}: needs ${need} max length${need > 1 ? "s" : ""} (e.g. ${Array(need).fill("32").join(", ")}) so the account size is known.`);
      else if (lens.length > need) warn(n, `${owner}.${f.name}: ${lens.length - need} extra max length value(s) ignored.`);
    }
    return p.type;
  };
  const checkFields = (n: FlowNode, owner: string, fields: SolFieldRow[], needsLen: boolean) => {
    const seen = new Set<string>();
    for (const f of fields) {
      if (seen.has(f.name)) err(n, `${owner} has two fields named "${f.name}".`);
      seen.add(f.name);
      checkField(n, owner, f, needsLen);
    }
  };
  for (const a of accounts) {
    if (a.d.fields.length === 0) warn(a.node, `Account "${a.d.name}" has no fields.`);
    checkFields(a.node, a.d.name, a.d.fields, true);
  }
  for (const t of types) checkFields(t.node, t.d.name, t.d.fields, true);
  for (const e of events) checkFields(e.node, e.d.name, e.d.fields, false);

  // Account sizes
  const accountSizes: Record<string, number> = {};
  for (const a of accounts) {
    const s = sizeOfFields(a.d.fields, sizeCtx);
    if (typeof s === "number") {
      accountSizes[a.d.name] = 8 + s;
      if (8 + s > 10240) warn(a.node, `Account "${a.d.name}" is ${8 + s} bytes; accounts created in an instruction are capped at 10,240 bytes.`);
    }
  }

  // PDA seeds by account type
  const pdaOf = new Map<string, Typed<SolPdaNodeData>>();
  for (const a of accounts) {
    const pe = edges.filter((e) => e.source === a.node.id).map((e) => nodes.find((n) => n.id === e.target)).filter((n) => n?.type === "sol-pda");
    if (pe.length > 1) warn(a.node, `Account "${a.d.name}" has more than one PDA node; using the first.`);
    if (pe[0]) pdaOf.set(a.d.name, { node: pe[0], d: pe[0].data as unknown as SolPdaNodeData });
  }
  for (const n of solNodes) {
    if (n.type === "sol-pda" && !edges.some((e) => e.target === n.id)) warn(n, "This PDA isn't connected to an Account node, so it has no effect.");
  }

  const argSeedExpr = (argName: string, argType: RType | undefined): string | null => {
    if (!argType) return null;
    if (argType.k === "prim" && argType.n !== "bool" && argType.n !== "f32" && argType.n !== "f64") return `${argName}.to_le_bytes().as_ref()`;
    if (argType.k === "pubkey") return `${argName}.as_ref()`;
    if (argType.k === "string") return `${argName}.as_bytes()`;
    if (argType.k === "array" && argType.t.k === "prim" && argType.t.n === "u8") return `${argName}.as_ref()`;
    return null;
  };

  /* ---- instructions ---- */
  let usesSpl = false;
  const instrChunks: { handler: string; accountsStruct: string; idlIx: AnchorIdl["instructions"][number] | null }[] = [];

  for (const ix of instructions) {
    const { node, d } = ix;
    if (!isIdent(d.name) || !isSnakeCase(d.name) || isRustKeyword(d.name)) continue;
    const ctxName = toPascal(d.name);
    const argTypes = new Map<string, RType>();
    const argSeen = new Set<string>();
    let ixOk = true;
    for (const a of d.args) {
      if (argSeen.has(a.name)) err(node, `${d.name}: two arguments are named "${a.name}".`);
      argSeen.add(a.name);
      const t = checkField(node, `${d.name} argument`, a, false);
      if (t) argTypes.set(a.name, t);
      else ixOk = false;
    }

    // accounts
    const rows = d.accounts;
    const names = new Set<string>();
    for (const r of rows) {
      if (!isIdent(r.name) || isRustKeyword(r.name)) {
        err(node, `${d.name}: "${r.name || "(blank)"}" isn't a valid account name.`);
        ixOk = false;
      }
      if (names.has(r.name)) {
        err(node, `${d.name}: two accounts are named "${r.name}".`);
        ixOk = false;
      }
      names.add(r.name);
      if (r.name === "ctx") {
        err(node, `${d.name}: an account can't be named "ctx".`);
        ixOk = false;
      }
    }
    const rowByName = new Map(rows.map((r) => [r.name, r]));
    const firstSigner = rows.find((r) => r.kind === "signer" && r.mut) ?? rows.find((r) => r.kind === "signer");
    const needsMut = new Set<string>();
    const payerOf = (r: SolInstrAccountRow): string => r.payer.trim() || firstSigner?.name || "";
    for (const r of rows) {
      if (r.init && r.kind === "account") {
        const payer = payerOf(r);
        if (!payer) {
          err(node, `${d.name}: "${r.name}" is created here (init) but there is no signer to pay for it. Add a Signer account.`);
          ixOk = false;
        } else if (!rowByName.has(payer)) {
          err(node, `${d.name}: payer "${payer}" for "${r.name}" isn't an account of this instruction.`);
          ixOk = false;
        } else needsMut.add(payer);
        if (!rows.some((x) => x.kind === "system_program")) {
          err(node, `${d.name}: creating "${r.name}" needs a System Program account. Add one named system_program.`);
          ixOk = false;
        }
      } else if (r.init) {
        warn(node, `${d.name}: "init" only applies to Account-kind accounts; ignored for "${r.name}".`);
      }
      if (r.close.trim()) {
        if (!rowByName.has(r.close.trim())) {
          err(node, `${d.name}: "${r.name}" closes to "${r.close}", which isn't an account of this instruction.`);
          ixOk = false;
        } else needsMut.add(r.close.trim());
      }
      if (r.kind === "account") {
        if (!typeNames.has(r.accountType) || !accounts.some((a) => a.d.name === r.accountType)) {
          err(node, `${d.name}: "${r.name}" is Account<${r.accountType || "?"}> but no Account node has that name.`);
          ixOk = false;
        }
      }
      if (r.kind === "unchecked" && !r.check.trim()) {
        warn(node, `${d.name}: "${r.name}" is unchecked; say why it is safe in its "CHECK" note.`);
      }
      if (r.kind === "token_program") usesSpl = true;
    }

    // Build account field lines
    let needsInstrAttr = false;
    const lines: string[] = [];
    const idlAccounts: IdlAccountItem[] = [];
    for (const r of rows) {
      const attrs: string[] = [];
      const isInit = r.init && r.kind === "account";
      const isMut = isInit || r.mut || needsMut.has(r.name) || !!r.close.trim();
      if (isInit) {
        attrs.push("init");
        attrs.push(`payer = ${payerOf(r) || "payer"}`);
        attrs.push(`space = ${r.space.trim() || `8 + ${r.accountType}::INIT_SPACE`}`);
      } else if (isMut) attrs.push("mut");

      const idl: IdlAccountItem = { name: r.name };
      const pda = r.kind === "account" && !r.skipPda ? pdaOf.get(r.accountType) : undefined;
      if (pda && ixOk) {
        const exprs: string[] = [];
        const idlSeeds: NonNullable<IdlAccountItem["pda"]>["seeds"] = [];
        let seedsOk = true;
        if (pda.d.seeds.length === 0) {
          err(pda.node, `PDA for "${r.accountType}" has no seeds.`);
          seedsOk = false;
        }
        if (pda.d.seeds.length > 16) {
          err(pda.node, "A PDA can have at most 16 seeds.");
          seedsOk = false;
        }
        for (const s of pda.d.seeds) {
          if (s.kind === "const") {
            const bytes = Array.from(s.value).map((c) => c.charCodeAt(0));
            if (!s.value || bytes.some((b) => b < 32 || b > 126)) {
              err(pda.node, `Constant seed "${s.value}" must be non-empty printable ASCII.`);
              seedsOk = false;
            } else if (bytes.length > 32) {
              err(pda.node, `Constant seed "${s.value}" is longer than 32 bytes.`);
              seedsOk = false;
            } else {
              exprs.push(`b"${rustEscape(s.value)}"`);
              idlSeeds.push({ kind: "const", value: bytes });
            }
          } else if (s.kind === "account") {
            const other = rowByName.get(s.value);
            if (!other || other.name === r.name) {
              err(node, `${d.name}: PDA seed for "${r.name}" refers to account "${s.value}", which isn't another account of this instruction.`);
              seedsOk = false;
            } else {
              exprs.push(`${s.value}.key().as_ref()`);
              idlSeeds.push({ kind: "account", path: s.value });
            }
          } else {
            const expr = argSeedExpr(s.value, argTypes.get(s.value));
            if (!argTypes.has(s.value)) {
              err(node, `${d.name}: PDA seed for "${r.name}" refers to argument "${s.value}", which this instruction doesn't take.`);
              seedsOk = false;
            } else if (!expr) {
              err(node, `${d.name}: argument "${s.value}" can't be used as a seed (use an integer, Pubkey, String or [u8; N]).`);
              seedsOk = false;
            } else {
              exprs.push(expr);
              idlSeeds.push({ kind: "arg", path: s.value });
              needsInstrAttr = true;
            }
          }
        }
        if (seedsOk) {
          attrs.push(`seeds = [${exprs.join(", ")}]`);
          const acct = accounts.find((a) => a.d.name === r.accountType);
          const hasBump = !isInit && acct?.d.fields.some((f) => f.name === "bump" && f.type.trim() === "u8");
          attrs.push(hasBump ? `bump = ${r.name}.bump` : "bump");
          idl.pda = { seeds: idlSeeds };
        }
      }
      if (r.hasOne.trim()) attrs.push(...r.hasOne.split(",").map((x) => x.trim()).filter(Boolean).map((x) => `has_one = ${x}`));
      if (r.constraint.trim()) attrs.push(`constraint = ${r.constraint.trim()}`);
      if (r.close.trim()) attrs.push(`close = ${r.close.trim()}`);

      let ty: string;
      switch (r.kind) {
        case "signer": ty = "Signer<'info>"; break;
        case "account": ty = `Account<'info, ${r.accountType}>`; break;
        case "unchecked": ty = "UncheckedAccount<'info>"; break;
        case "system_program": ty = "Program<'info, System>"; break;
        case "token_program": ty = "Program<'info, Token>"; break;
      }
      if (r.kind === "unchecked") lines.push(`    /// CHECK: ${r.check.trim().replace(/\n+/g, " ") || "not read or written by this program"}`);
      if (attrs.length) lines.push(`    #[account(${attrs.join(", ")})]`);
      lines.push(`    pub ${r.name}: ${ty},`);

      if (isMut) idl.writable = true;
      if (r.kind === "signer" || (isInit && !idl.pda)) idl.signer = true;
      if (r.kind === "system_program") idl.address = SYSTEM_PROGRAM_ID;
      if (r.kind === "token_program") idl.address = TOKEN_PROGRAM_ID;
      idlAccounts.push(idl);
    }

    const usesLifetime = rows.length > 0;
    const instrAttr = needsInstrAttr && d.args.length ? `#[instruction(${d.args.map((a) => `${a.name}: ${a.type.trim()}`).join(", ")})]\n` : "";
    const accountsStruct =
      `#[derive(Accounts)]\n${instrAttr}pub struct ${ctxName}${usesLifetime ? "<'info>" : ""} {` +
      (lines.length ? `\n${lines.join("\n")}\n}` : "}");

    // handler
    const argList = d.args.map((a) => `${a.name}: ${a.type.trim()}`).join(", ");
    const sig = `pub fn ${d.name}(ctx: Context<${ctxName}${usesLifetime ? "" : ""}>${argList ? ", " + argList : ""}) -> Result<()>`;
    const bodyLines = d.body.replace(/\s+$/, "").split("\n").filter((l, i, a) => !(l.trim() === "" && a.slice(0, i).every((x) => x.trim() === "")));
    const last = [...bodyLines].reverse().find((l) => l.trim() !== "")?.trim() ?? "";
    const endsWithOk = /^Ok\(.*\)$/.test(last) || /^return\s+Ok\(.*\);$/.test(last) || /^return\s+err!\(/.test(last) || /^return\s+Err\(/.test(last);
    const body = [...bodyLines.map((l) => (l ? `        ${l}` : "")), ...(endsWithOk ? [] : ["        Ok(())"])];
    const doc = d.docs?.trim() ? d.docs.trim().split("\n").map((l) => `    /// ${l}`).join("\n") + "\n" : "";
    const handler = `${doc}    ${sig} {\n${body.join("\n")}\n    }`;

    if (rows.some((r) => r.kind === "account") && !/ctx\./.test(d.body) && d.body.trim()) {
      // nothing: body may not need ctx
    }
    instrChunks.push({
      handler,
      accountsStruct,
      idlIx: ixOk
        ? {
            name: d.name,
            discriminator: discriminator(`global:${d.name}`),
            accounts: idlAccounts,
            args: d.args.map((a) => ({ name: a.name, type: toIdlType(rtypeCache.get(a.id)!) })),
          }
        : null,
    });
  }

  /* ---- data structs ---- */
  const structOut = (kind: "account" | "type" | "event", name: string, fields: SolFieldRow[], docs?: string) => {
    const head =
      kind === "account" ? "#[account]\n#[derive(InitSpace)]\n"
      : kind === "type" ? "#[derive(AnchorSerialize, AnchorDeserialize, Clone, InitSpace)]\n"
      : "#[event]\n";
    const doc = docs?.trim() ? docs.trim().split("\n").map((l) => `/// ${l}`).join("\n") + "\n" : "";
    const body = fields.map((f) => {
      const lens = kind === "event" ? [] : parseMaxLens(f.maxLen) ?? [];
      const ml = lens.length ? `    #[max_len(${lens.join(", ")})]\n` : "";
      const effective = lens.length && rtypeCache.get(f.id) ? ml : "";
      return `${effective}    pub ${f.name}: ${f.type.trim()},`;
    });
    return `${doc}${head}pub struct ${name} {${body.length ? "\n" + body.join("\n") + "\n" : ""}}`;
  };

  const errorChunks: string[] = [];
  const idlErrors: AnchorIdl["errors"] = [];
  errorEnums.forEach((e, k) => {
    const seen = new Set<string>();
    const offset = 6000 + k * 100;
    if (e.d.variants.length === 0) warn(e.node, `Error enum "${e.d.name}" has no variants.`);
    if (e.d.variants.length > 100) err(e.node, "At most 100 variants per error enum.");
    const lines: string[] = [];
    e.d.variants.forEach((v, j) => {
      if (!isIdent(v.name) || isRustKeyword(v.name) || !isPascalCase(v.name)) err(e.node, `Error variant "${v.name}" must be a PascalCase identifier.`);
      if (seen.has(v.name)) err(e.node, `Two variants are named "${v.name}".`);
      seen.add(v.name);
      lines.push(v.msg.trim() ? `    #[msg("${rustEscape(v.msg.trim())}")]\n    ${v.name},` : `    ${v.name},`);
      idlErrors.push({ code: offset + j, name: v.name, ...(v.msg.trim() ? { msg: v.msg.trim() } : {}) });
    });
    const attr = k === 0 ? "#[error_code]" : `#[error_code(offset = ${offset})]`;
    errorChunks.push(`${attr}\npub enum ${e.d.name} {\n${lines.join("\n")}\n}`);
  });
  if (errorEnums.length > 1) warn(null, "Several error enums: the first starts at code 6000, each later one at +100 (6100, 6200…) so codes never overlap.");

  /* ---- assemble Rust ---- */
  const header: string[] = ["use anchor_lang::prelude::*;"];
  if (usesSpl) header.push("use anchor_spl::token::Token;");
  const out: string[] = [header.join("\n"), `declare_id!("${program.programId.trim()}");`];

  const moduleCustom = customs.filter((c) => c.d.scope === "module").map((c) => c.d.code.trim()).filter(Boolean);
  const fileCustom = customs.filter((c) => c.d.scope !== "module").map((c) => c.d.code.trim()).filter(Boolean);
  const progDoc = program.docs?.trim() ? program.docs.trim().split("\n").map((l) => `/// ${l}`).join("\n") + "\n" : "";
  const modBody = ["    use super::*;", ...instrChunks.map((c) => "\n" + c.handler), ...moduleCustom.map((c) => "\n" + c.split("\n").map((l) => (l ? "    " + l : l)).join("\n"))];
  out.push(`${progDoc}#[program]\npub mod ${program.name} {\n${modBody.join("\n")}\n}`);
  for (const c of instrChunks) out.push(c.accountsStruct);
  for (const a of accounts) out.push(structOut("account", a.d.name, a.d.fields, a.d.docs));
  for (const t of types) out.push(structOut("type", t.d.name, t.d.fields, t.d.docs));
  for (const e of events) out.push(structOut("event", e.d.name, e.d.fields, e.d.docs));
  out.push(...errorChunks);
  out.push(...fileCustom);
  const rust = out.join("\n\n") + "\n";

  /* ---- IDL ---- */
  const idlField = (f: SolFieldRow) => ({ name: f.name, type: rtypeCache.has(f.id) ? toIdlType(rtypeCache.get(f.id)!) : "bytes" });
  const idl: AnchorIdl = {
    address: program.programId.trim(),
    metadata: { name: program.name, version: "0.1.0", spec: "0.1.0", description: "Created with Flava" },
    instructions: instrChunks.flatMap((c) => (c.idlIx ? [c.idlIx] : [])),
    accounts: accounts.map((a) => ({ name: a.d.name, discriminator: discriminator(`account:${a.d.name}`) })),
    events: events.map((e) => ({ name: e.d.name, discriminator: discriminator(`event:${e.d.name}`) })),
    errors: idlErrors,
    types: [...accounts, ...types, ...events].map((x) => ({
      name: x.d.name,
      type: { kind: "struct" as const, fields: x.d.fields.map(idlField) },
    })),
  };

  return {
    rust,
    idl,
    programName: program.name,
    programId: program.programId.trim(),
    usesSpl,
    errors,
    warnings,
    issues,
    accountSizes,
    summary: { instructions: idl.instructions.length, accounts: accounts.length, events: events.length, errors: idlErrors.length },
  };
}
