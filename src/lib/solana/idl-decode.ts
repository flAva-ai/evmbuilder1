import { discriminator } from "./anchor-compiler";
import { base58Encode } from "@/server/base58";

/* Reads Anchor accounts, instruction data and events using an IDL (Anchor 0.30+ format). Everything here is
 * pure: bytes in, plain JSON-able values out (big numbers as strings), so it runs in the browser and in tests. */

export type LooseType = string | { vec: LooseType } | { option: LooseType } | { array: [LooseType, number | { generic: string }] } | { defined: { name: string; generics?: unknown[] } | string } | { coption: LooseType } | { [k: string]: unknown };

export interface LooseField {
  name?: string;
  type: LooseType;
}
export interface LooseTypeDef {
  name: string;
  type: { kind: "struct"; fields?: (LooseField | LooseType)[] } | { kind: "enum"; variants: { name: string; fields?: (LooseField | LooseType)[] }[] } | { kind: "type"; alias: LooseType };
}
export interface LooseIdl {
  address?: string;
  metadata?: { name?: string };
  instructions: { name: string; discriminator?: number[]; accounts?: LooseAccountItem[]; args?: LooseField[] }[];
  accounts?: { name: string; discriminator?: number[] }[];
  events?: { name: string; discriminator?: number[] }[];
  errors?: { code: number; name: string; msg?: string }[];
  types?: LooseTypeDef[];
}
export interface LooseAccountItem {
  name: string;
  accounts?: LooseAccountItem[];
}

export class DecodeError extends Error {}

const snake = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/([A-Z])([A-Z][a-z])/g, "$1_$2").toLowerCase();

/** Accepts the IDL as an object or text. Fills in any missing discriminators from the names. */
export function parseIdl(input: unknown): { idl: LooseIdl } | { error: string } {
  let json = input;
  if (typeof input === "string") {
    try {
      json = JSON.parse(input);
    } catch {
      return { error: "That isn't valid JSON. Paste the contents of the program's IDL file (target/idl/<name>.json)." };
    }
  }
  if (!json || typeof json !== "object") return { error: "An IDL is a JSON object." };
  const o = json as Record<string, unknown>;
  if (!Array.isArray(o.instructions)) return { error: "This doesn't look like an Anchor IDL: it has no \"instructions\" list." };
  const legacy = o.instructions.some((i) => i && typeof i === "object" && !("discriminator" in i)) && !("metadata" in o && (o.metadata as Record<string, unknown>)?.spec);
  const idl = JSON.parse(JSON.stringify(o)) as LooseIdl;
  for (const i of idl.instructions) {
    if (typeof i?.name !== "string") return { error: "An instruction in this IDL has no name." };
    i.discriminator ??= discriminator(`global:${snake(i.name)}`);
  }
  const rawAccounts = (o.accounts ?? []) as { name: string }[];
  idl.accounts = rawAccounts.map((a) => ({ ...(a as object), name: a.name, discriminator: (a as { discriminator?: number[] }).discriminator ?? discriminator(`account:${a.name}`) }));
  idl.events = ((o.events ?? []) as { name: string }[]).map((e) => ({ ...(e as object), name: e.name, discriminator: (e as { discriminator?: number[] }).discriminator ?? discriminator(`event:${e.name}`) }));
  // Pre-0.30 IDLs keep account layouts inside "accounts"; move them into "types" so one decoder handles both.
  if (legacy || rawAccounts.some((a) => "type" in (a as object))) {
    const types = [...(idl.types ?? [])];
    for (const a of rawAccounts as unknown as { name: string; type?: LooseTypeDef["type"] }[]) if (a.type && !types.some((t) => t.name === a.name)) types.push({ name: a.name, type: a.type });
    idl.types = types;
  }
  return { idl };
}

/* ------------------------------ reader ------------------------------ */

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export const hexOf = (b: Uint8Array | number[]) => toHex(Uint8Array.from(b));

class Reader {
  private view: DataView;
  pos = 0;
  constructor(public bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  get left() {
    return this.bytes.length - this.pos;
  }
  need(n: number) {
    if (n < 0 || this.left < n) throw new DecodeError(`The data ended early: needed ${n} more bytes at offset ${this.pos} but only ${Math.max(0, this.left)} remain.`);
  }
  u8() {
    this.need(1);
    return this.view.getUint8(this.pos++);
  }
  u16() {
    this.need(2);
    const v = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }
  u32() {
    this.need(4);
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }
  /** Unsigned integer of `bytes` bytes as a bigint. */
  uint(bytes: number): bigint {
    this.need(bytes);
    let v = BigInt(0);
    for (let i = bytes - 1; i >= 0; i--) v = (v << BigInt(8)) | BigInt(this.bytes[this.pos + i]);
    this.pos += bytes;
    return v;
  }
  int(bytes: number): bigint {
    const u = this.uint(bytes);
    const bits = BigInt(bytes * 8);
    return u >> (bits - BigInt(1)) ? u - (BigInt(1) << bits) : u;
  }
  take(n: number): Uint8Array {
    this.need(n);
    const out = this.bytes.slice(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
  f32() {
    this.need(4);
    const v = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }
  f64() {
    this.need(8);
    const v = this.view.getFloat64(this.pos, true);
    this.pos += 8;
    return v;
  }
}

export type Decoded = string | number | boolean | null | Decoded[] | { [k: string]: Decoded };

function decodeType(r: Reader, type: LooseType, types: LooseTypeDef[], depth = 0): Decoded {
  if (depth > 24) throw new DecodeError("The type nests too deeply to read.");
  if (typeof type === "string") {
    switch (type) {
      case "bool":
        return r.u8() !== 0;
      case "u8":
        return r.u8();
      case "i8": {
        const v = r.u8();
        return v > 127 ? v - 256 : v;
      }
      case "u16":
        return r.u16();
      case "i16": {
        const v = r.u16();
        return v > 32767 ? v - 65536 : v;
      }
      case "u32":
        return r.u32();
      case "i32":
        return r.u32() | 0;
      case "u64":
        return r.uint(8).toString();
      case "i64":
        return r.int(8).toString();
      case "u128":
        return r.uint(16).toString();
      case "i128":
        return r.int(16).toString();
      case "u256":
        return r.uint(32).toString();
      case "i256":
        return r.int(32).toString();
      case "f32":
        return r.f32();
      case "f64":
        return r.f64();
      case "pubkey":
      case "publicKey":
        return base58Encode(r.take(32));
      case "string": {
        const n = r.u32();
        r.need(n);
        return new TextDecoder().decode(r.take(n));
      }
      case "bytes": {
        const n = r.u32();
        return "0x" + toHex(r.take(n));
      }
      default:
        throw new DecodeError(`Unknown type "${type}".`);
    }
  }
  const t = type as Record<string, unknown>;
  if ("vec" in t) {
    const n = r.u32();
    if (n > r.left) throw new DecodeError(`A list claims ${n} items but only ${r.left} bytes remain.`);
    const out: Decoded[] = [];
    for (let i = 0; i < n; i++) out.push(decodeType(r, t.vec as LooseType, types, depth + 1));
    return out;
  }
  if ("option" in t) return r.u8() === 0 ? null : decodeType(r, t.option as LooseType, types, depth + 1);
  if ("coption" in t) return r.u32() === 0 ? null : decodeType(r, t.coption as LooseType, types, depth + 1);
  if ("array" in t) {
    const [inner, len] = t.array as [LooseType, number | { generic: string }];
    if (typeof len !== "number") throw new DecodeError("Generic array lengths aren't supported.");
    const out: Decoded[] = [];
    for (let i = 0; i < len; i++) out.push(decodeType(r, inner, types, depth + 1));
    return out;
  }
  if ("defined" in t) {
    const d = t.defined as { name: string } | string;
    const name = typeof d === "string" ? d : d.name;
    const def = types.find((x) => x.name === name);
    if (!def) throw new DecodeError(`The IDL doesn't define the type "${name}".`);
    return decodeDef(r, def, types, depth + 1);
  }
  throw new DecodeError("An unsupported type appears in this IDL.");
}

function decodeFields(r: Reader, fields: (LooseField | LooseType)[] | undefined, types: LooseTypeDef[], depth: number): Decoded {
  if (!fields || fields.length === 0) return {};
  const named = typeof fields[0] === "object" && fields[0] !== null && "name" in (fields[0] as object) && "type" in (fields[0] as object);
  if (named) {
    const out: Record<string, Decoded> = {};
    for (const f of fields as LooseField[]) out[f.name ?? `field${Object.keys(out).length}`] = decodeType(r, f.type, types, depth + 1);
    return out;
  }
  return (fields as LooseType[]).map((f) => decodeType(r, f, types, depth + 1));
}

function decodeDef(r: Reader, def: LooseTypeDef, types: LooseTypeDef[], depth: number): Decoded {
  const t = def.type;
  if (t.kind === "struct") return decodeFields(r, t.fields, types, depth);
  if (t.kind === "type") return decodeType(r, t.alias, types, depth);
  const idx = r.u8();
  const v = t.variants[idx];
  if (!v) throw new DecodeError(`Variant number ${idx} doesn't exist in ${def.name}.`);
  if (!v.fields || v.fields.length === 0) return v.name;
  return { [v.name]: decodeFields(r, v.fields, types, depth) };
}

/* ------------------------------ public API ------------------------------ */

const sameDisc = (a: Uint8Array, b: number[] | undefined) => !!b && b.length === 8 && a.length >= 8 && b.every((x, i) => a[i] === x);

export interface DecodedAccount {
  name: string;
  value: Decoded;
  /** Bytes left over after the fields; non-zero usually means the IDL is for a different version. */
  trailingBytes: number;
}

/** Which of the IDL's accounts this data is, by its first 8 bytes. */
export function accountNameOf(idl: LooseIdl, data: Uint8Array): string | null {
  return idl.accounts?.find((a) => sameDisc(data, a.discriminator))?.name ?? null;
}

export function decodeAccountData(idl: LooseIdl, data: Uint8Array): DecodedAccount | null {
  const name = accountNameOf(idl, data);
  if (!name) return null;
  const def = idl.types?.find((t) => t.name === name);
  if (!def) throw new DecodeError(`The IDL lists the account "${name}" but doesn't define its fields.`);
  const r = new Reader(data);
  r.pos = 8;
  const value = decodeDef(r, def, idl.types ?? [], 0);
  return { name, value, trailingBytes: r.left };
}

export interface DecodedInstruction {
  name: string;
  args: { name: string; value: Decoded }[];
  /** Account names in order, with nested groups flattened. */
  accountNames: string[];
  trailingBytes: number;
}

function flattenAccounts(items: LooseAccountItem[] | undefined, out: string[] = [], prefix = ""): string[] {
  for (const a of items ?? []) {
    if (a.accounts) flattenAccounts(a.accounts, out, `${prefix}${a.name}.`);
    else out.push(prefix + a.name);
  }
  return out;
}

export function decodeInstructionData(idl: LooseIdl, data: Uint8Array): DecodedInstruction | null {
  const ix = idl.instructions.find((i) => sameDisc(data, i.discriminator));
  if (!ix) return null;
  const r = new Reader(data);
  r.pos = 8;
  const args = (ix.args ?? []).map((a) => ({ name: a.name ?? "arg", value: decodeType(r, a.type, idl.types ?? []) }));
  return { name: ix.name, args, accountNames: flattenAccounts(ix.accounts), trailingBytes: r.left };
}

/** An Anchor event from a "Program data: <base64>" log line. */
export function decodeEventData(idl: LooseIdl, data: Uint8Array): { name: string; value: Decoded } | null {
  const ev = idl.events?.find((e) => sameDisc(data, e.discriminator));
  if (!ev) return null;
  const def = idl.types?.find((t) => t.name === ev.name);
  if (!def) return { name: ev.name, value: {} };
  const r = new Reader(data);
  r.pos = 8;
  return { name: ev.name, value: decodeDef(r, def, idl.types ?? [], 0) };
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Looks an error code up in the IDL's custom errors, then in Anchor's own list. */
export function describeErrorCode(code: number, idl?: LooseIdl | null): { name: string; msg: string; source: "program" | "anchor" } | null {
  const custom = idl?.errors?.find((e) => e.code === code);
  if (custom) return { name: custom.name, msg: custom.msg ?? "", source: "program" };
  const a = ANCHOR_ERRORS[code];
  return a ? { name: a[0], msg: a[1], source: "anchor" } : null;
}

/** Errors every Anchor program can return (framework codes below 6000). */
export const ANCHOR_ERRORS: Record<number, [string, string]> = {
  100: ["InstructionMissing", "The 8 byte instruction identifier is missing"],
  101: ["InstructionFallbackNotFound", "The program has no fallback function and the instruction wasn't recognised"],
  102: ["InstructionDidNotDeserialize", "The instruction data couldn't be read"],
  103: ["InstructionDidNotSerialize", "The instruction data couldn't be written"],
  2000: ["ConstraintMut", "A mut constraint was violated: the account must be writable"],
  2001: ["ConstraintHasOne", "A has_one constraint was violated: the stored key doesn't match the account passed"],
  2002: ["ConstraintSigner", "A signer constraint was violated: the account must sign"],
  2003: ["ConstraintRaw", "A constraint expression was false"],
  2004: ["ConstraintOwner", "An owner constraint was violated"],
  2005: ["ConstraintRentExempt", "A rent exemption constraint was violated"],
  2006: ["ConstraintSeeds", "A seeds constraint was violated: the address isn't the PDA for these seeds"],
  2007: ["ConstraintExecutable", "An executable constraint was violated"],
  2008: ["ConstraintState", "Deprecated state constraint"],
  2009: ["ConstraintAssociated", "An associated constraint was violated"],
  2010: ["ConstraintAssociatedInit", "An associated init constraint was violated"],
  2011: ["ConstraintClose", "A close constraint was violated"],
  2012: ["ConstraintAddress", "An address constraint was violated: the account isn't the expected address"],
  2013: ["ConstraintZero", "A zero constraint was violated: the account isn't empty"],
  2014: ["ConstraintTokenMint", "A token mint constraint was violated"],
  2015: ["ConstraintTokenOwner", "A token owner constraint was violated"],
  2016: ["ConstraintMintMintAuthority", "A mint authority constraint was violated"],
  2017: ["ConstraintMintFreezeAuthority", "A mint freeze authority constraint was violated"],
  2018: ["ConstraintMintDecimals", "A mint decimals constraint was violated"],
  2019: ["ConstraintSpace", "A space constraint was violated: the account is the wrong size"],
  2020: ["ConstraintAccountIsNone", "A required account wasn't provided"],
  2500: ["RequireViolated", "A require! check failed"],
  2501: ["RequireEqViolated", "A require_eq! check failed"],
  2502: ["RequireKeysEqViolated", "A require_keys_eq! check failed"],
  2503: ["RequireNeqViolated", "A require_neq! check failed"],
  2504: ["RequireKeysNeqViolated", "A require_keys_neq! check failed"],
  2505: ["RequireGtViolated", "A require_gt! check failed"],
  2506: ["RequireGteViolated", "A require_gte! check failed"],
  3000: ["AccountDiscriminatorAlreadySet", "The account discriminator was already set on this account"],
  3001: ["AccountDiscriminatorNotFound", "No 8 byte discriminator was found on the account"],
  3002: ["AccountDiscriminatorMismatch", "The account is a different type than the instruction expected"],
  3003: ["AccountDidNotDeserialize", "The account data couldn't be read as the expected type"],
  3004: ["AccountDidNotSerialize", "The account data couldn't be written"],
  3005: ["AccountNotEnoughKeys", "Not enough accounts were passed to the instruction"],
  3006: ["AccountNotMutable", "The account was passed as read-only but must be writable"],
  3007: ["AccountOwnedByWrongProgram", "The account is owned by a different program than expected"],
  3008: ["InvalidProgramId", "The program id is wrong"],
  3009: ["InvalidProgramExecutable", "The program account isn't executable"],
  3010: ["AccountNotSigner", "The account did not sign the transaction"],
  3011: ["AccountNotSystemOwned", "The account isn't owned by the System program"],
  3012: ["AccountNotInitialized", "The account hasn't been initialised"],
  3013: ["AccountNotProgramData", "The account isn't a program data account"],
  3014: ["AccountNotAssociatedTokenAccount", "The account isn't the associated token account"],
  3015: ["AccountSysvarMismatch", "The sysvar account is the wrong one"],
  3016: ["AccountReallocExceedsLimit", "The account was resized by more than the limit allows"],
  3017: ["AccountDuplicateReallocs", "The account was resized twice in one instruction"],
  4100: ["DeclaredProgramIdMismatch", "declare_id! doesn't match the program's deployed address"],
  4101: ["TryingToInitPayerAsProgramAccount", "The payer can't also be the account being created"],
  4102: ["InvalidNumericConversion", "A number was out of range for its type"],
  5000: ["Deprecated", "This feature is deprecated"],
};
