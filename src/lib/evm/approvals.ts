import { formatUnits, getAddress, isAddress, parseAbi, type Address } from "viem";

export const APPROVAL_ABI = parseAbi([
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
]);

/** Allowances at or above this are what wallets and apps send for "unlimited". */
export const UNLIMITED_FROM = BigInt(2) ** BigInt(255);

export type AllowanceLevel = "none" | "limited" | "unlimited";

export function describeAllowance(value: bigint, decimals: number): { text: string; level: AllowanceLevel } {
  if (value === BigInt(0)) return { text: "None", level: "none" };
  if (value >= UNLIMITED_FROM) return { text: "Unlimited", level: "unlimited" };
  return { text: formatUnits(value, decimals), level: "limited" };
}

export interface Pair {
  token: Address;
  spender: Address;
}

export const MAX_PAIRS = 40;

/** Lines of `token, spender`. Rejects bad addresses and repeats. */
export function parsePairs(text: string): { pairs: Pair[]; errors: string[] } {
  const pairs: Pair[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  if (lines.length > MAX_PAIRS) errors.push(`At most ${MAX_PAIRS} lines at a time.`);
  lines.slice(0, MAX_PAIRS).forEach((line, i) => {
    const parts = line.split(/[\s,;]+/).filter(Boolean);
    const at = `Line ${i + 1}`;
    if (parts.length !== 2) return void errors.push(`${at}: use "token address, spender address".`);
    const [t, s] = parts;
    if (!isAddress(t, { strict: false })) return void errors.push(`${at}: "${t.slice(0, 12)}" isn't a valid token address.`);
    if (!isAddress(s, { strict: false })) return void errors.push(`${at}: "${s.slice(0, 12)}" isn't a valid spender address.`);
    const key = `${t.toLowerCase()}:${s.toLowerCase()}`;
    if (seen.has(key)) return void errors.push(`${at}: that pair is already in the list.`);
    seen.add(key);
    pairs.push({ token: getAddress(t), spender: getAddress(s) });
  });
  return { pairs, errors };
}
