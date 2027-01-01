import { ComputeBudgetProgram, PublicKey, Transaction, TransactionInstruction, type Connection } from "@solana/web3.js";
import { readU64le, u64le } from "./bytes";
import { sendInstructions, type WalletSigner } from "./deploy";
import { ATA_PROGRAM, TOKEN_PROGRAM, createAtaIdempotent } from "./token";
import { TOKEN_2022_PROGRAM, createAtaIdempotent2022 } from "./token2022";
import { withPriorityFee } from "./priority";

/** Send one SPL token (original Token program or Token-2022) to many wallets, creating their token accounts as needed. */

export const MAX_RECIPIENTS = 500;
/** Each transaction asks for this many compute units, enough for several account creations. */
export const SEND_UNIT_LIMIT = 400_000;

export interface Recipient {
  address: string;
  /** Amount in base units. */
  amount: bigint;
}

export interface ParsedList {
  rows: Recipient[];
  errors: string[];
  total: bigint;
}

/** "1.5" with 6 decimals becomes 1500000. Returns null when the text isn't a positive amount that fits the decimals. */
export function toBaseUnits(text: string, decimals: number): bigint | null {
  const m = /^(\d{1,15})(?:\.(\d{1,9}))?$/.exec(text.trim());
  if (!m) return null;
  const frac = m[2] ?? "";
  if (frac.length > decimals) return null;
  const v = BigInt(m[1]) * BigInt(10) ** BigInt(decimals) + (frac ? BigInt(frac.padEnd(decimals, "0")) : BigInt(0));
  return v > BigInt(0) && v <= BigInt("18446744073709551615") ? v : null;
}

/** Parses lines of `address, amount` (comma, space or tab). Rejects bad addresses and amounts and repeated addresses, so nobody is paid twice by accident. */
export function parseRecipients(text: string, decimals: number): ParsedList {
  const rows: Recipient[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  if (lines.length > MAX_RECIPIENTS) errors.push(`At most ${MAX_RECIPIENTS} recipients at a time.`);
  lines.slice(0, MAX_RECIPIENTS).forEach((line, i) => {
    const [addr, amt, ...extra] = line.split(/[\s,;]+/).filter(Boolean);
    const at = `Line ${i + 1}`;
    if (!addr || !amt || extra.length) return void errors.push(`${at}: use "address, amount".`);
    let key: PublicKey;
    try {
      key = new PublicKey(addr);
    } catch {
      return void errors.push(`${at}: "${addr.slice(0, 12)}" isn't a valid address.`);
    }
    const base = toBaseUnits(amt, decimals);
    if (base === null) return void errors.push(`${at}: "${amt}" isn't a positive amount with at most ${decimals} decimal places.`);
    const k = key.toBase58();
    if (seen.has(k)) return void errors.push(`${at}: ${k.slice(0, 8)}… is already in the list.`);
    seen.add(k);
    rows.push({ address: k, amount: base });
  });
  return { rows, errors, total: rows.reduce((a, r) => a + r.amount, BigInt(0)) };
}

export const formatUnits = (v: bigint, decimals: number): string => {
  const s = v.toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, s.length - decimals);
  const frac = decimals ? s.slice(-decimals).replace(/0+$/, "") : "";
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (frac ? "." + frac : "");
};

export interface SplMint {
  program: PublicKey;
  decimals: number;
  is2022: boolean;
}

export async function readMint(conn: Connection, mint: PublicKey): Promise<SplMint | { error: string }> {
  const a = await conn.getAccountInfo(mint, "confirmed");
  if (!a) return { error: "No token found at that address on this network. Check the address and the network." };
  const is2022 = a.owner.equals(TOKEN_2022_PROGRAM);
  if (!is2022 && !a.owner.equals(TOKEN_PROGRAM)) return { error: "That address isn't a token mint." };
  if (a.data.length < 82 || a.data[45] !== 1) return { error: "That token mint isn't initialised." };
  return { program: a.owner, decimals: a.data[44], is2022 };
}

export const ataFor = (owner: PublicKey, mint: PublicKey, program: PublicKey) => PublicKey.findProgramAddressSync([owner.toBuffer(), program.toBuffer(), mint.toBuffer()], ATA_PROGRAM)[0];

/** How many base units the wallet holds of this token (0 when it has no account). */
export async function balanceOf(conn: Connection, owner: PublicKey, mint: PublicKey, program: PublicKey): Promise<bigint> {
  const a = await conn.getAccountInfo(ataFor(owner, mint, program), "confirmed");
  return a && a.data.length >= 72 ? readU64le(a.data, 64) : BigInt(0);
}

/** TransferChecked (12): the amount and decimals are both checked by the token program. */
export function transferChecked(program: PublicKey, source: PublicKey, mint: PublicKey, dest: PublicKey, owner: PublicKey, amount: bigint, decimals: number): TransactionInstruction {
  const d = Buffer.concat([Buffer.from([12]), u64le(amount), Buffer.from([decimals])]);
  return new TransactionInstruction({
    programId: program,
    keys: [
      { pubkey: source, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: dest, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data: d,
  });
}

function recipientInstructions(me: PublicKey, mint: PublicKey, m: SplMint, r: Recipient): TransactionInstruction[] {
  const to = new PublicKey(r.address);
  const create = m.is2022 ? createAtaIdempotent2022(me, to, mint) : createAtaIdempotent(me, to, mint);
  return [create, transferChecked(m.program, ataFor(me, mint, m.program), mint, ataFor(to, mint, m.program), me, r.amount, m.decimals)];
}

const DUMMY_HASH = "11111111111111111111111111111111";
/** Largest size a serialised transaction may have, with headroom for the priority-fee instruction. */
const MAX_TX_BYTES = 1100;

/** Groups recipients into as few transactions as fit, measuring the real serialised size. */
export function planBatches(me: PublicKey, mint: PublicKey, m: SplMint, rows: Recipient[], priority?: number): Recipient[][] {
  const batches: Recipient[][] = [];
  let cur: Recipient[] = [];
  const size = (list: Recipient[]) => {
    const tx = new Transaction({ feePayer: me, recentBlockhash: DUMMY_HASH });
    tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: SEND_UNIT_LIMIT }), ...withPriorityFee(list.flatMap((r) => recipientInstructions(me, mint, m, r)), priority));
    return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).length + 64; // + one signature
  };
  for (const r of rows) {
    if (cur.length && size([...cur, r]) > MAX_TX_BYTES) {
      batches.push(cur);
      cur = [];
    }
    cur.push(r);
  }
  if (cur.length) batches.push(cur);
  return batches;
}

export interface SendProgress {
  done: number;
  total: number;
  signatures: string[];
  /** Recipients whose transaction failed; the list that remains to retry. */
  failed: Recipient[];
  error?: string;
}

/** Sends batch by batch. Stops at the first failure so nothing after it is sent; the unsent rows come back in `failed`. */
export async function sendTokens(conn: Connection, wallet: WalletSigner, mint: PublicKey, m: SplMint, rows: Recipient[], onProgress?: (p: SendProgress) => void, priority?: number): Promise<SendProgress> {
  const batches = planBatches(wallet.publicKey, mint, m, rows, priority);
  const prog: SendProgress = { done: 0, total: rows.length, signatures: [], failed: [] };
  for (let i = 0; i < batches.length; i++) {
    try {
      const ixs = [ComputeBudgetProgram.setComputeUnitLimit({ units: SEND_UNIT_LIMIT }), ...batches[i].flatMap((r) => recipientInstructions(wallet.publicKey, mint, m, r))];
      prog.signatures.push(await sendInstructions(conn, wallet, ixs, [], priority));
      prog.done += batches[i].length;
      onProgress?.({ ...prog });
    } catch (e) {
      prog.failed = batches.slice(i).flat();
      prog.error = e instanceof Error ? e.message.split("\n")[0] : "A transaction failed.";
      onProgress?.({ ...prog });
      return prog;
    }
  }
  return prog;
}
