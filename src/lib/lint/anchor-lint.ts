import { blank } from "@/lib/solana/import-verify";
import { buildReport, lineSnippet, type LintFinding, type LintReport, type RuleInfo, type Severity } from "./types";

/* A rule-based reader for Anchor programs. Like the Solidity lint it is a free first pass: it knows the
 * common ways Anchor programs go wrong and will miss program-specific logic. */

export const ANCHOR_RULES: RuleInfo[] = [
  { id: "missing-signer", title: "Authority account that isn't a Signer" },
  { id: "no-signer", title: "Instruction that writes state without any signer" },
  { id: "missing-has-one", title: "State account not tied to its authority" },
  { id: "arbitrary-cpi", title: "Program account that isn't a typed Program" },
  { id: "unchecked-account", title: "UncheckedAccount / AccountInfo" },
  { id: "init-if-needed", title: "init_if_needed" },
  { id: "close-unchecked", title: "close without an authority check" },
  { id: "arithmetic", title: "Unchecked arithmetic" },
  { id: "raw-cpi", title: "Raw invoke / invoke_signed" },
  { id: "direct-lamports", title: "Direct lamport changes" },
  { id: "remaining-accounts", title: "remaining_accounts" },
  { id: "unwrap", title: "unwrap / expect" },
  { id: "narrowing-cast", title: "Narrowing integer cast" },
  { id: "token-account-unchecked", title: "Token account with no mint or owner check" },
  { id: "duplicate-mutable", title: "Same account type passed twice" },
  { id: "user-bump", title: "Bump chosen by the caller" },
];

const AUTHORITY_NAME = /^(authority|owner|admin|payer|signer|creator|governor|manager|operator|user|depositor|voter|maker|taker|sender|player|member|delegate|multisig|treasury_authority)$|_(authority|owner|admin|signer)$/;

interface Field {
  name: string;
  type: string;
  attrs: string;
  line: number;
}
interface AccountsStruct {
  name: string;
  line: number;
  fields: Field[];
}

function bodyEnd(src: string, open: number): number {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return i;
  }
  return src.length;
}

function lineAt(src: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < src.length; i++) if (src[i] === "\n") line++;
  return line;
}

function splitTopLevel(body: string, sep: string): { text: string; start: number }[] {
  const parts: { text: string; start: number }[] = [];
  let depth = 0;
  let cur = "";
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === "(" || c === "[" || c === "{" || (c === "<" && body[i - 1] !== "-")) depth++;
    else if (c === ")" || c === "]" || c === "}" || (c === ">" && body[i - 1] !== "-")) depth--;
    if (c === sep && depth <= 0) {
      parts.push({ text: cur, start });
      cur = "";
      start = i + 1;
    } else cur += c;
  }
  if (cur.trim()) parts.push({ text: cur, start });
  return parts;
}

function parseFields(body: string, baseOffset: number, src: string): Field[] {
  const out: Field[] = [];
  for (const part of splitTopLevel(body, ",")) {
    const attrs = [...part.text.matchAll(/#\[\s*account\s*\(([\s\S]*?)\)\s*\]/g)].map((m) => m[1]).join(", ");
    const m = /(?:pub\s+)?(\w+)\s*:\s*([\s\S]+?)\s*$/.exec(part.text.replace(/#\[[\s\S]*?\]\s*/g, ""));
    if (!m) continue;
    const idx = baseOffset + part.start + part.text.search(/(?:pub\s+)?\w+\s*:/);
    out.push({ name: m[1], type: m[2].replace(/\s+/g, " "), attrs, line: lineAt(src, Math.max(0, idx)) });
  }
  return out;
}

const hasConstraint = (f: Field) => /\b(has_one|constraint|seeds|address)\b/.test(f.attrs);
const isMut = (f: Field) => /(^|[\s,(])mut([\s,)]|$)/.test(f.attrs) || /\binit\b|\binit_if_needed\b/.test(f.attrs);

export function lintAnchor(source: string): LintReport {
  if (!/anchor_lang|#\[\s*program\s*\]|derive\s*\(\s*Accounts/.test(source)) {
    return buildReport("anchor", [], ANCHOR_RULES, "This doesn't look like Anchor code.");
  }
  const code = blank(source);
  const raw = source.split("\n");
  const findings: LintFinding[] = [];
  const add = (rule: string, severity: Severity, line: number, title: string, description: string, recommendation: string, scope?: string) => {
    findings.push({ id: `${rule}:${scope ?? ""}:${line}:${title}`, rule, severity, title, description, recommendation, line, snippet: lineSnippet(source, line), scope });
  };

  /* ---- Accounts structs ---- */
  const structs: AccountsStruct[] = [];
  for (const m of code.matchAll(/#\[\s*derive\s*\([^)]*\bAccounts\b[^)]*\)\s*\]\s*(?:#\[[^\]]*\]\s*)*pub\s+struct\s+(\w+)\s*(?:<[^>]*>)?\s*\{/g)) {
    const open = m.index! + m[0].length - 1;
    const end = bodyEnd(code, open);
    structs.push({ name: m[1], line: lineAt(code, m.index!), fields: parseFields(code.slice(open + 1, end), open + 1, code) });
  }

  // Which #[account] data structs carry an authority-like Pubkey field.
  const authorityFieldOf = new Map<string, string>();
  for (const m of code.matchAll(/#\[\s*account(?:\s*\([^)]*\))?\s*\]\s*(?:#\[[^\]]*\]\s*)*pub\s+struct\s+(\w+)\s*(?:<[^>]*>)?\s*\{/g)) {
    const open = m.index! + m[0].length - 1;
    for (const f of parseFields(code.slice(open + 1, bodyEnd(code, open)), open + 1, code)) {
      if (/^Pubkey$/.test(f.type) && /^(authority|owner|admin|creator|governor|manager|maker|operator)$|_(authority|owner|admin)$/.test(f.name)) {
        authorityFieldOf.set(m[1], f.name);
        break;
      }
    }
  }

  /** A `/// CHECK:` explanation directly above the field (through its attributes). */
  const hasCheckComment = (line: number) => {
    for (let l = line - 2; l >= 0 && l >= line - 12; l--) {
      const t = (raw[l] ?? "").trim();
      if (/^\/\/\/?\s*CHECK:/i.test(t) || /CHECK:/.test(t)) return true;
      if (t === "" || t.startsWith("//") || t.startsWith("#[") || t.startsWith(")") || /^[\w"'=>.:,()\s&-]+,?$/.test(t)) continue;
      break;
    }
    return false;
  };

  for (const s of structs) {
    const scope = s.name;
    const hasSigner = s.fields.some((f) => /^Signer\b/.test(f.type));
    for (const f of s.fields) {
      const unchecked = /^(UncheckedAccount|AccountInfo)\b/.test(f.type);

      const authorityLike = (unchecked || /^SystemAccount\b/.test(f.type)) && AUTHORITY_NAME.test(f.name) && !hasConstraint(f);
      if (unchecked && /(^|_)program$/.test(f.name) && !/\baddress\b/.test(f.attrs)) {
        add("arbitrary-cpi", "high", f.line, `${f.name} can be any program`, "A program passed in as an unchecked account can be replaced by an attacker's program, and a CPI would then run their code with your accounts.", "Type it as Program<'info, Token> (or the right program), or add address = <program id>.", scope);
      } else if (unchecked && !authorityLike) {
        if (!hasCheckComment(f.line)) {
          add("unchecked-account", "high", f.line, `${f.name} isn't validated and isn't explained`, "Anchor does no checks on this account, and there is no /// CHECK: comment saying why that is safe.", "Check it with constraints (address, owner, seeds) or a typed account, or add a /// CHECK: comment that explains the safety argument.", scope);
        } else if (!hasConstraint(f)) {
          add("unchecked-account", "low", f.line, `${f.name} is unchecked`, "This account is documented as safe, but nothing in the struct enforces it.", "Prefer a typed account or a constraint (address, owner, seeds) over a comment.", scope);
        }
      }

      if (authorityLike) {
        add("missing-signer", isMut(f) ? "high" : "medium", f.line, `${f.name} isn't a Signer`, `${f.name} looks like an authority but isn't required to sign, so anyone can pass someone else's address and act as them.`, "Use Signer<'info>, or add a constraint that ties it to a signer.", scope);
      }

      if (/\binit_if_needed\b/.test(f.attrs)) {
        add("init-if-needed", "medium", f.line, "init_if_needed", "An account that already exists is reused as is, so an attacker can pre-create or re-initialise it with their own data. It also needs the init-if-needed cargo feature.", "Use init, and handle the existing-account case in a separate instruction. If you keep it, check every field that matters after the call.", scope);
      }

      if (/\bclose\s*=/.test(f.attrs) && !hasConstraint(f)) {
        add("close-unchecked", "medium", f.line, `${f.name} can be closed by any signer`, "A closed account returns its lamports to the destination. With no has_one or constraint, any signer can close an account that isn't theirs.", "Add has_one = authority (or a constraint) to the account you close.", scope);
      }

      // The account's data struct names an authority, and this struct never ties the account to it.
      const m = /^Account\s*<\s*'\w+\s*,\s*(\w+)\s*>$/.exec(f.type);
      if (m && authorityFieldOf.has(m[1]) && isMut(f) && !/\binit(_if_needed)?\b/.test(f.attrs) && !hasConstraint(f)) {
        const auth = authorityFieldOf.get(m[1])!;
        add("missing-has-one", "high", f.line, `${f.name} isn't tied to its ${auth}`, `${m[1]} stores a ${auth}, but nothing here checks that it is the signer. Any user could pass in someone else's ${m[1]} and change it.`, `Add has_one = ${auth} to #[account(...)], with a Signer field of the same name.`, scope);
      }
    }

    // Two mutable accounts of one type can be the very same account, so a transfer "from a to b" can be a to a.
    const byType = new Map<string, Field[]>();
    for (const f of s.fields) {
      const tm = /^Account\s*<\s*'\w+\s*,\s*(\w+)\s*>$/.exec(f.type);
      if (tm && isMut(f) && !/\binit(_if_needed)?\b/.test(f.attrs)) byType.set(tm[1], [...(byType.get(tm[1]) ?? []), f]);
    }
    for (const [ty, fs] of byType) {
      if (fs.length > 1 && !fs.some((f) => /\.key\(\)\s*!=|\bkey\s*\(\)\s*!=|!=/.test(f.attrs)) && ty !== "Mint") {
        add("duplicate-mutable", "medium", fs[1].line, `${fs.map((f) => f.name).join(" and ")} could be the same account`, `Both are mutable ${ty} accounts. A caller can pass one account for both, which breaks logic that assumes they are different (transfers, swaps).`, `Add constraint = ${fs[0].name}.key() != ${fs[1].name}.key() to one of them.`, scope);
      }
    }
    for (const f of s.fields) {
      if (/^Account\s*<\s*'\w+\s*,\s*(?:\w+::)*TokenAccount\s*>$/.test(f.type) && !/\btoken::|\bassociated_token::|\bconstraint\b|\baddress\b|\bseeds\b|\binit(_if_needed)?\b/.test(f.attrs)) {
        add("token-account-unchecked", "medium", f.line, `${f.name} has no mint or owner check`, "Any token account of any mint can be passed in, so a worthless token can be swapped for the one you expect.", "Add token::mint = <mint> and token::authority = <owner> (or associated_token::mint / authority) to #[account(...)].", scope);
      }
      if (/\bbump\s*=\s*(?:(?:args|params|data|input)\.\w*bump|bump_seed|\w*_bump)\b/.test(f.attrs)) {
        add("user-bump", "low", f.line, `${f.name}: bump comes from the caller`, "If the caller picks the bump, they can use a non-canonical one and create a second address for the same seeds.", "Use bump alone (Anchor finds the canonical one), or bump = account.bump from stored data.", scope);
      }
    }

    const mutState = s.fields.some((f) => isMut(f) && /^Account\b/.test(f.type));
    if (mutState && !hasSigner) {
      add("no-signer", "medium", s.line, `${s.name} needs no signer`, "This instruction changes accounts but doesn't require anyone to sign, so anyone can call it.", "Add a Signer and tie the accounts to it with has_one or seeds, unless this is deliberately permissionless.", scope);
    }
  }

  /* ---- code-level patterns ---- */
  const lines = code.split("\n");
  // Skip #[cfg(test)] modules: panics and casts in tests are fine.
  const testRanges: [number, number][] = [];
  for (const m of code.matchAll(/#\[\s*cfg\s*\(\s*test\s*\)\s*\]\s*(?:#\[[^\]]*\]\s*)*mod\s+\w+\s*\{/g)) {
    const open = m.index! + m[0].length - 1;
    testRanges.push([lineAt(code, m.index!), lineAt(code, bodyEnd(code, open))]);
  }
  const inTest = (line: number) => testRanges.some(([a, b]) => line >= a && line <= b);

  const fnAt = (lineNo: number): string | undefined => {
    for (let l = lineNo - 1; l >= 0; l--) {
      const m = /\bfn\s+(\w+)/.exec(lines[l]);
      if (m) return m[1];
    }
    return undefined;
  };

  /** Whether the function containing `line` looks at rent, which is what makes editing lamports by hand safe. */
  const fnChecksRent = (line: number): boolean => {
    let start = line - 1;
    while (start > 0 && !/\bfn\s+\w+/.test(lines[start])) start--;
    let end = line;
    while (end < lines.length && !/\bfn\s+\w+/.test(lines[end])) end++;
    return /minimum_balance|Rent\s*::|\brent\b/.test(lines.slice(start, end).join("\n"));
  };

  lines.forEach((text, i) => {
    const line = i + 1;
    if (inTest(line)) return;
    const scope = fnAt(line);

    if (/\b(?:\w+::)*invoke(?:_signed)?\s*\(/.test(text) && !/\bfn\s+invoke/.test(text)) {
      add("raw-cpi", "medium", line, "Raw invoke / invoke_signed", "A raw invoke doesn't check that the target program is the one you expect, and a wrong program id runs someone else's code.", "Use Anchor's CpiContext with a typed Program account, or check the program id before calling.", scope);
    }
    if (/try_borrow_mut_lamports|\.lamports\.borrow_mut\(\)|\*\*\s*[\w.()]+\.lamports\(\)/.test(text) || /\*\*\s*[\w.]+\.to_account_info\(\)\.try_borrow_mut_lamports/.test(text)) {
      add("direct-lamports", fnChecksRent(line) ? "low" : "medium", line, "Direct lamport changes", "Editing lamports by hand skips the System program's checks, and a mistake can break rent exemption or the lamport total of the transaction.", "Use a System program transfer where you can. If you must edit lamports, check owner, rent exemption and that the total is unchanged.", scope);
    }
    if (/\bremaining_accounts\b/.test(text)) {
      add("remaining-accounts", "low", line, "remaining_accounts", "Accounts passed this way aren't checked by Anchor's constraints: no owner, signer or type check.", "Check each account's owner, key and type yourself before you use it.", scope);
    }
    if (/\.\s*unwrap\s*\(\s*\)|\.\s*expect\s*\(/.test(text)) {
      add("unwrap", "low", line, "unwrap / expect", "A panic aborts the transaction with an opaque error and no custom error code, which is hard for clients to handle.", "Use ok_or(MyError::...)? or the ? operator with a custom #[error_code].", scope);
    }
    if (/\bas\s+(?:u8|u16|u32|i8|i16|i32)\b/.test(text)) {
      add("narrowing-cast", "low", line, "Narrowing integer cast", "An `as` cast to a smaller type silently drops the high bits, so a large value wraps around.", "Use try_from(...).map_err(...) so an out-of-range value returns an error.", scope);
    }
    // Compound arithmetic on a variable amount, or a plain `let x = a - b;`
    const compound = /([\w.\]\[()]+)\s*([-+*])=\s*([^;]+);/.exec(text);
    const plain = /\blet\s+(?:mut\s+)?\w+\s*(?::\s*\w+)?\s*=\s*([\w.()]+)\s*([-+*])\s*([\w.()]+)\s*;/.exec(text);
    if (!/checked_|saturating_|wrapping_/.test(text)) {
      const rhs = compound ? compound[3].trim() : null;
      const variable = compound ? !/^[\d_]+(?:u\d+|i\d+)?$/.test(rhs!) : false;
      if ((compound && variable) || (plain && !(/^[\d_]+$/.test(plain[1]) && /^[\d_]+$/.test(plain[3])))) {
        add("arithmetic", "low", line, "Unchecked arithmetic", "Plain +, - and * wrap silently when overflow checks are off, or panic when they are on. Either way the result isn't a clean error.", "Use checked_add / checked_sub / checked_mul with ok_or(MyError::Overflow)?, and keep overflow-checks = true in Cargo.toml.", scope);
      }
    }
  });

  return buildReport("anchor", findings, ANCHOR_RULES);
}
