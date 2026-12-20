/**
 * The subset of Rust types Anchor accounts, instruction arguments and events can use,
 * parsed from the text the user types into a field row.
 */

export type RType =
  | { k: "prim"; n: PrimName }
  | { k: "string" }
  | { k: "pubkey" }
  | { k: "vec"; t: RType }
  | { k: "option"; t: RType }
  | { k: "array"; t: RType; len: number }
  | { k: "defined"; n: string };

export const PRIMS = ["bool", "u8", "i8", "u16", "i16", "u32", "i32", "u64", "i64", "u128", "i128", "f32", "f64"] as const;
export type PrimName = (typeof PRIMS)[number];

const PRIM_SIZE: Record<PrimName, number> = {
  bool: 1, u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, i32: 4, u64: 8, i64: 8, u128: 16, i128: 16, f32: 4, f64: 8,
};

export const COMMON_TYPES = [
  "u64", "u32", "u16", "u8", "i64", "i32", "u128", "bool", "Pubkey", "String", "Vec<u8>", "Vec<Pubkey>",
  "Option<Pubkey>", "Option<u64>", "[u8; 32]", "f64",
];

export type ParseTypeResult = { ok: true; type: RType } | { ok: false; error: string };

class Parser {
  private i = 0;
  constructor(private readonly s: string) {}

  private ws() {
    while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++;
  }
  private eat(tok: string): boolean {
    this.ws();
    if (this.s.startsWith(tok, this.i)) {
      this.i += tok.length;
      return true;
    }
    return false;
  }
  private ident(): string | null {
    this.ws();
    const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.s.slice(this.i));
    if (!m) return null;
    this.i += m[0].length;
    return m[0];
  }

  parse(): RType {
    const t = this.type();
    this.ws();
    if (this.i < this.s.length) throw new Error(`Unexpected "${this.s.slice(this.i, this.i + 8)}" in type "${this.s}".`);
    return t;
  }

  private type(): RType {
    this.ws();
    if (this.eat("[")) {
      const inner = this.type();
      if (!this.eat(";")) throw new Error(`Array type "${this.s}" needs a length, like [u8; 32].`);
      this.ws();
      const m = /^\d+/.exec(this.s.slice(this.i));
      if (!m) throw new Error(`Array length in "${this.s}" must be a number.`);
      this.i += m[0].length;
      if (!this.eat("]")) throw new Error(`Missing "]" in "${this.s}".`);
      const len = Number(m[0]);
      if (len < 1 || len > 65535) throw new Error(`Array length ${len} is out of range.`);
      return { k: "array", t: inner, len };
    }
    const id = this.ident();
    if (!id) throw new Error(`Expected a type in "${this.s}".`);
    // Allow fully qualified Pubkey: anchor_lang::prelude::Pubkey, solana_program::pubkey::Pubkey
    let name = id;
    while (this.eat("::")) {
      const next = this.ident();
      if (!next) throw new Error(`Bad path in "${this.s}".`);
      name = next;
    }
    if (name === "Vec" || name === "Option") {
      if (!this.eat("<")) throw new Error(`${name} needs a type, like ${name}<u64>.`);
      const inner = this.type();
      if (!this.eat(">")) throw new Error(`Missing ">" in "${this.s}".`);
      return name === "Vec" ? { k: "vec", t: inner } : { k: "option", t: inner };
    }
    if ((PRIMS as readonly string[]).includes(name)) return { k: "prim", n: name as PrimName };
    if (name === "String") return { k: "string" };
    if (name === "Pubkey") return { k: "pubkey" };
    if (name === "usize" || name === "isize") throw new Error(`"${name}" can't be serialized on-chain; use u64 / i64.`);
    if (name === "str" || name === "bytes") throw new Error(`Use String (or Vec<u8>) instead of "${name}".`);
    return { k: "defined", n: name };
  }
}

export function parseRustType(text: string): ParseTypeResult {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: "Type is empty." };
  try {
    return { ok: true, type: new Parser(trimmed).parse() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export function formatRustType(t: RType): string {
  switch (t.k) {
    case "prim": return t.n;
    case "string": return "String";
    case "pubkey": return "Pubkey";
    case "vec": return `Vec<${formatRustType(t.t)}>`;
    case "option": return `Option<${formatRustType(t.t)}>`;
    case "array": return `[${formatRustType(t.t)}; ${t.len}]`;
    case "defined": return t.n;
  }
}

/** Anchor IDL (spec 0.1.0) type. */
export type IdlType =
  | string
  | { vec: IdlType }
  | { option: IdlType }
  | { array: [IdlType, number] }
  | { defined: { name: string } };

export function toIdlType(t: RType): IdlType {
  switch (t.k) {
    case "prim": return t.n;
    case "string": return "string";
    case "pubkey": return "pubkey";
    case "vec": return t.t.k === "prim" && t.t.n === "u8" ? "bytes" : { vec: toIdlType(t.t) };
    case "option": return { option: toIdlType(t.t) };
    case "array": return { array: [toIdlType(t.t), t.len] };
    case "defined": return { defined: { name: t.n } };
  }
}

/** Does this type need a `#[max_len]` to derive InitSpace? Returns how many lengths it consumes. */
export function maxLenCount(t: RType): number {
  switch (t.k) {
    case "string": return 1;
    case "vec": return 1 + maxLenCount(t.t);
    case "option": return maxLenCount(t.t);
    case "array": return maxLenCount(t.t);
    default: return 0;
  }
}

export function parseMaxLens(text: string | undefined): number[] | null {
  if (!text || !text.trim()) return [];
  const parts = text.split(",").map((p) => p.trim());
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : NaN));
  return nums.some((n) => !Number.isInteger(n) || n < 0 || n > 1_000_000) ? null : nums;
}

export interface SizeCtx {
  /** Fields of a user-defined type by name (for `defined` types), or undefined if unknown. */
  fieldsOf: (name: string) => { type: string; maxLen?: string }[] | undefined;
  /** Names currently being expanded, to stop cycles. */
  seen?: Set<string>;
}

/** Serialized size in bytes of a value of type `t` (what `#[derive(InitSpace)]` computes), or an error string. */
export function sizeOfType(t: RType, lens: number[], ctx: SizeCtx): { size: number; used: number } | string {
  switch (t.k) {
    case "prim": return { size: PRIM_SIZE[t.n], used: 0 };
    case "pubkey": return { size: 32, used: 0 };
    case "string": {
      if (lens.length < 1) return "needs a max length";
      return { size: 4 + lens[0], used: 1 };
    }
    case "vec": {
      if (lens.length < 1) return "needs a max length";
      const inner = sizeOfType(t.t, lens.slice(1), ctx);
      if (typeof inner === "string") return inner;
      return { size: 4 + lens[0] * inner.size, used: 1 + inner.used };
    }
    case "option": {
      const inner = sizeOfType(t.t, lens, ctx);
      if (typeof inner === "string") return inner;
      return { size: 1 + inner.size, used: inner.used };
    }
    case "array": {
      const inner = sizeOfType(t.t, lens, ctx);
      if (typeof inner === "string") return inner;
      return { size: t.len * inner.size, used: inner.used };
    }
    case "defined": {
      const fields = ctx.fieldsOf(t.n);
      if (!fields) return `unknown type "${t.n}"`;
      const seen = new Set(ctx.seen ?? []);
      if (seen.has(t.n)) return `"${t.n}" contains itself`;
      seen.add(t.n);
      const total = sizeOfFields(fields, { ...ctx, seen });
      return typeof total === "string" ? total : { size: total, used: 0 };
    }
  }
}

export function sizeOfFields(fields: { type: string; maxLen?: string }[], ctx: SizeCtx): number | string {
  let total = 0;
  for (const f of fields) {
    const p = parseRustType(f.type);
    if (!p.ok) return p.error;
    const lens = parseMaxLens(f.maxLen);
    if (!lens) return "max length must be numbers";
    const s = sizeOfType(p.type, lens, ctx);
    if (typeof s === "string") return s;
    total += s.size;
  }
  return total;
}
