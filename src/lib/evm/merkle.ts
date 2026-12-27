import { encodeAbiParameters, getAddress, isAddress, keccak256, parseUnits, concat, type Hex } from "viem";

export interface AirdropRow {
  address: string;
  amount: bigint;
}
export interface AirdropTree {
  root: Hex;
  total: bigint;
  claims: Record<string, { amount: string; proof: Hex[] }>;
  count: number;
}

/** Reads `address,amount` lines (amount in whole tokens, decimals allowed). Returns rows and plain-language problems. */
export function parseAirdropCsv(text: string, decimals: number): { rows: AirdropRow[]; problems: string[] } {
  const rows: AirdropRow[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const [a, v, ...rest] = line.split(/[,;\t ]+/);
    if (/^address$/i.test(a)) return;
    if (rest.length || !v) return void problems.push(`Line ${i + 1}: use "address,amount".`);
    if (!isAddress(a)) return void problems.push(`Line ${i + 1}: ${a.slice(0, 14)} isn't a valid address.`);
    if (!/^\d+(\.\d+)?$/.test(v)) return void problems.push(`Line ${i + 1}: the amount must be a number.`);
    let amount: bigint;
    try {
      amount = parseUnits(v, decimals);
    } catch {
      return void problems.push(`Line ${i + 1}: too many decimal places for this token.`);
    }
    if (amount === BigInt(0)) return void problems.push(`Line ${i + 1}: the amount is zero.`);
    const key = getAddress(a);
    if (seen.has(key)) return void problems.push(`Line ${i + 1}: ${key.slice(0, 10)}… appears twice.`);
    seen.add(key);
    rows.push({ address: key, amount });
  });
  if (rows.length > 20000) problems.push("That is more than 20,000 addresses. Split it into several airdrops.");
  return { rows, problems };
}

const leafOf = (a: string, amount: bigint): Hex => keccak256(keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [a as Hex, amount])));
const pair = (x: Hex, y: Hex): Hex => (BigInt(x) < BigInt(y) ? keccak256(concat([x, y])) : keccak256(concat([y, x])));

/** A Merkle tree that OpenZeppelin's MerkleProof accepts (double-hashed leaves, sorted pairs). */
export function buildAirdropTree(rows: AirdropRow[]): AirdropTree {
  if (!rows.length) throw new Error("Add at least one address.");
  const leaves = rows.map((r) => ({ ...r, leaf: leafOf(r.address, r.amount) })).sort((a, b) => (BigInt(a.leaf) < BigInt(b.leaf) ? -1 : 1));
  const layers: Hex[][] = [leaves.map((l) => l.leaf)];
  while (layers[layers.length - 1].length > 1) {
    const cur = layers[layers.length - 1];
    const next: Hex[] = [];
    for (let i = 0; i < cur.length; i += 2) next.push(i + 1 < cur.length ? pair(cur[i], cur[i + 1]) : cur[i]);
    layers.push(next);
  }
  const claims: AirdropTree["claims"] = {};
  leaves.forEach((l, idx) => {
    const proof: Hex[] = [];
    let i = idx;
    for (let h = 0; h < layers.length - 1; h++) {
      const sib = i ^ 1;
      if (sib < layers[h].length) proof.push(layers[h][sib]);
      i = i >> 1;
    }
    claims[l.address] = { amount: l.amount.toString(), proof };
  });
  return { root: layers[layers.length - 1][0], total: rows.reduce((s, r) => s + r.amount, BigInt(0)), claims, count: rows.length };
}
