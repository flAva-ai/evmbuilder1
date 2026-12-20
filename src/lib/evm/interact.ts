import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError, isAddress, parseUnits, type Abi } from "viem";

/** An ABI parameter, with the sub-fields of tuples. */
export interface AbiParamFull {
  name?: string;
  type: string;
  components?: AbiParamFull[];
  internalType?: string;
}

export interface AbiFn {
  name: string;
  inputs: AbiParamFull[];
  outputs: AbiParamFull[];
  stateMutability: "pure" | "view" | "nonpayable" | "payable";
  /** name(type,type): unique even for overloaded functions. */
  signature: string;
}

export function paramType(p: AbiParamFull): string {
  if (!p.type.startsWith("tuple")) return p.type;
  const inner = `(${(p.components ?? []).map(paramType).join(",")})`;
  return inner + p.type.slice("tuple".length);
}

/** Accepts a bare ABI array, a Hardhat/Foundry artifact ({ abi: [...] }) or either as a JSON string. */
export function parseAbiText(text: string): { abi: Abi } | { error: string } {
  let json: unknown;
  try {
    json = JSON.parse(text.trim());
  } catch {
    return { error: "That isn't valid JSON. Paste the ABI array (it starts with [ ) or a build artifact with an \"abi\" field." };
  }
  if (typeof json === "string") {
    try {
      json = JSON.parse(json);
    } catch {
      return { error: "That isn't valid JSON." };
    }
  }
  if (json && !Array.isArray(json) && typeof json === "object" && Array.isArray((json as { abi?: unknown }).abi)) json = (json as { abi: unknown[] }).abi;
  if (!Array.isArray(json)) return { error: "Expected an ABI: a JSON array of functions and events." };
  if (json.length === 0) return { error: "That ABI is empty." };
  for (const [i, item] of json.entries()) {
    if (!item || typeof item !== "object" || typeof (item as { type?: unknown }).type !== "string") return { error: `Entry ${i + 1} isn't an ABI item (it needs a "type").` };
  }
  return { abi: json as Abi };
}

export function abiFunctions(abi: Abi): { reads: AbiFn[]; writes: AbiFn[] } {
  const reads: AbiFn[] = [];
  const writes: AbiFn[] = [];
  for (const item of abi as unknown as Record<string, unknown>[]) {
    if (item.type !== "function" || typeof item.name !== "string") continue;
    const inputs = (item.inputs as AbiParamFull[] | undefined) ?? [];
    const fn: AbiFn = {
      name: item.name,
      inputs,
      outputs: (item.outputs as AbiParamFull[] | undefined) ?? [],
      stateMutability: (item.stateMutability as AbiFn["stateMutability"]) ?? (item.constant ? "view" : item.payable ? "payable" : "nonpayable"),
      signature: `${item.name}(${inputs.map(paramType).join(",")})`,
    };
    (fn.stateMutability === "view" || fn.stateMutability === "pure" ? reads : writes).push(fn);
  }
  const byName = (a: AbiFn, b: AbiFn) => a.name.localeCompare(b.name) || a.signature.localeCompare(b.signature);
  return { reads: reads.sort(byName), writes: writes.sort(byName) };
}

const UINT_RE = /^(u?int)(\d*)$/;

function intBits(type: string): { signed: boolean; bits: number } | null {
  const m = UINT_RE.exec(type);
  if (!m) return null;
  return { signed: m[1] === "int", bits: m[2] ? Number(m[2]) : 256 };
}

/**
 * Turns what a person typed into a bigint. Plain numbers and 0x hex are used as they are; a unit lets you
 * write 0.5 ether, 20 gwei or 1e18.
 */
export function parseAmount(raw: string): bigint {
  const s = raw.trim().replace(/_/g, "");
  if (!s) throw new Error("Enter a number.");
  const unit = /^(-?[\d.]+)\s*(ether|eth|gwei|wei)$/i.exec(s);
  if (unit) {
    const decimals = /^(ether|eth)$/i.test(unit[2]) ? 18 : /^gwei$/i.test(unit[2]) ? 9 : 0;
    try {
      return parseUnits(unit[1], decimals);
    } catch {
      throw new Error(`"${unit[1]}" isn't a valid number.`);
    }
  }
  if (/^-?0x[0-9a-f]+$/i.test(s)) return s.startsWith("-") ? -BigInt(s.slice(1)) : BigInt(s);
  if (/^-?\d+$/.test(s)) return BigInt(s);
  const sci = /^(-?)(\d+)(?:\.(\d+))?e\+?(\d+)$/i.exec(s);
  if (sci) {
    const frac = sci[3] ?? "";
    const exp = Number(sci[4]);
    if (frac.length > exp) throw new Error(`${s} isn't a whole number.`);
    const v = BigInt(sci[2] + frac + "0".repeat(exp - frac.length));
    return sci[1] ? -v : v;
  }
  throw new Error(`"${raw.trim()}" isn't a whole number. Write digits only, 0x hex, 1e18, or a unit like 0.1 ether.`);
}

function isHex(s: string) {
  return /^0x[0-9a-fA-F]*$/.test(s);
}

/** Converts one value (already JSON-parsed for arrays and tuples) to what viem expects for `param`. */
export function coerceValue(param: AbiParamFull, value: unknown, label: string): unknown {
  const type = param.type;
  const arr = /^(.*)\[(\d*)\]$/.exec(type);
  if (arr) {
    if (!Array.isArray(value)) throw new Error(`${label}: expected a JSON array like [1, 2, 3].`);
    if (arr[2] && value.length !== Number(arr[2])) throw new Error(`${label}: expected ${arr[2]} items, got ${value.length}.`);
    const inner: AbiParamFull = { ...param, type: arr[1] };
    return value.map((v, i) => coerceValue(inner, v, `${label}[${i}]`));
  }
  if (type === "tuple") {
    const comps = param.components ?? [];
    if (Array.isArray(value)) {
      if (value.length !== comps.length) throw new Error(`${label}: expected ${comps.length} fields, got ${value.length}.`);
      return comps.map((c, i) => coerceValue(c, value[i], `${label}.${c.name || i}`));
    }
    if (value && typeof value === "object") {
      const obj = value as Record<string, unknown>;
      return comps.map((c, i) => {
        const key = c.name || String(i);
        if (!(key in obj)) throw new Error(`${label}: missing field "${key}".`);
        return coerceValue(c, obj[key], `${label}.${key}`);
      });
    }
    throw new Error(`${label}: expected a JSON object or array.`);
  }

  let text: string;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) && intBits(type)) throw new Error(`${label}: write large numbers as a string, for example "1000000000000000000".`);
    text = String(value);
  } else if (typeof value === "boolean") text = String(value);
  else if (typeof value === "string") text = value;
  else throw new Error(`${label}: unexpected value.`);

  const ib = intBits(type);
  if (ib) {
    const n = parseAmount(text);
    const zero = BigInt(0);
    if (!ib.signed && n < zero) throw new Error(`${label}: ${type} can't be negative.`);
    const one = BigInt(1);
    const max = ib.signed ? (one << BigInt(ib.bits - 1)) - one : (one << BigInt(ib.bits)) - one;
    const min = ib.signed ? -(one << BigInt(ib.bits - 1)) : zero;
    if (n > max || n < min) throw new Error(`${label}: ${text.trim()} doesn't fit in ${type}.`);
    return n;
  }
  if (type === "bool") {
    const s = text.trim().toLowerCase();
    if (["true", "1", "yes"].includes(s)) return true;
    if (["false", "0", "no", ""].includes(s)) return false;
    throw new Error(`${label}: enter true or false.`);
  }
  if (type === "address") {
    const s = text.trim();
    if (!isAddress(s)) throw new Error(`${label}: not a valid address (0x followed by 40 hex characters; a mixed-case address must have the right checksum).`);
    return s;
  }
  if (type === "string") return text;
  if (type === "bytes") {
    const s = text.trim() || "0x";
    if (!isHex(s) || s.length % 2 !== 0) throw new Error(`${label}: bytes must be hex with an even number of digits, like 0x1234.`);
    return s;
  }
  const fixed = /^bytes(\d+)$/.exec(type);
  if (fixed) {
    const s = text.trim();
    if (!isHex(s) || s.length !== 2 + Number(fixed[1]) * 2) throw new Error(`${label}: ${type} needs exactly ${fixed[1]} bytes (${Number(fixed[1]) * 2} hex digits after 0x).`);
    return s;
  }
  throw new Error(`${label}: the type ${type} isn't supported here.`);
}

/** One typed field's text to a value. Arrays and tuples are written as JSON. */
export function parseArg(param: AbiParamFull, raw: string, index = 0): unknown {
  const label = param.name || `argument ${index + 1}`;
  if (param.type.endsWith("]") || param.type === "tuple") {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new Error(`${label}: write ${param.type.startsWith("tuple") ? "a JSON object or array" : "a JSON array"}, for example ${param.type.endsWith("]") ? "[1, 2, 3]" : '{"field": 1}'}.`);
    }
    return coerceValue(param, json, label);
  }
  return coerceValue(param, raw, label);
}

export function parseArgs(fn: Pick<AbiFn, "inputs">, values: string[]): unknown[] {
  return fn.inputs.map((p, i) => parseArg(p, values[i] ?? "", i));
}

const replacer = (_: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);

/** Readable text for whatever a call returned: bigints as digits, structures as indented JSON. */
export function formatValue(v: unknown): string {
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "string") return v;
  if (v === undefined || v === null) return String(v);
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  return JSON.stringify(v, replacer, 2);
}

/** Formats the outputs of a read with their names, one per line when there are several. */
export function formatResult(outputs: AbiParamFull[], result: unknown): string {
  if (outputs.length === 0) return "(no return value)";
  if (outputs.length === 1) return formatValue(result);
  const list = Array.isArray(result) ? result : [];
  return outputs.map((o, i) => `${o.name || `[${i}]`}: ${formatValue(list[i])}`).join("\n");
}

/** A short, human message from a viem error: the revert reason when there is one. */
export function friendlyError(e: unknown): string {
  if (e instanceof BaseError) {
    if (e.walk((x) => x instanceof UserRejectedRequestError)) return "You rejected the request in your wallet.";
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    if (revert) {
      if (revert.data?.errorName) {
        const args = revert.data.args?.length ? `(${revert.data.args.map(formatValue).join(", ")})` : "";
        return `Reverted: ${revert.data.errorName}${args}`;
      }
      if (revert.reason) return `Reverted: ${revert.reason}`;
      return "Reverted with no reason given.";
    }
    return e.shortMessage;
  }
  if (e instanceof Error) return e.message.split("\n")[0];
  return "Something went wrong.";
}
