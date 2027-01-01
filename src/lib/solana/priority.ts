import { ComputeBudgetProgram, type TransactionInstruction } from "@solana/web3.js";

/** Hard ceiling, in micro-lamports per compute unit. At 1.4M units that is 0.014 SOL for one transaction. */
export const MAX_PRIORITY_MICRO_LAMPORTS = 10_000_000;

const COMPUTE_BUDGET_ID = ComputeBudgetProgram.programId.toBase58();

/** True when the list already sets a compute-unit price (ComputeBudget instruction 3). */
export function hasPriceInstruction(ixs: TransactionInstruction[]): boolean {
  return ixs.some((ix) => ix.programId.toBase58() === COMPUTE_BUDGET_ID && ix.data[0] === 3);
}

/** Parses a user-typed fee. Returns a whole number in range, or an error sentence. */
export function parsePriority(text: string): { ok: true; value: number } | { ok: false; error: string } {
  const t = text.trim();
  if (t === "") return { ok: true, value: 0 };
  if (!/^\d+$/.test(t)) return { ok: false, error: "Enter a whole number of micro-lamports, or leave it empty for no priority fee." };
  const n = Number(t);
  if (n > MAX_PRIORITY_MICRO_LAMPORTS) return { ok: false, error: `That is above the safety limit of ${MAX_PRIORITY_MICRO_LAMPORTS.toLocaleString()} micro-lamports per compute unit.` };
  return { ok: true, value: n };
}

/** Puts a compute-unit price first, unless one is already there or the fee is zero/unset. */
export function withPriorityFee(ixs: TransactionInstruction[], microLamports: number | undefined): TransactionInstruction[] {
  if (!microLamports || microLamports <= 0 || hasPriceInstruction(ixs)) return ixs;
  const n = Math.min(Math.floor(microLamports), MAX_PRIORITY_MICRO_LAMPORTS);
  return [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: n }), ...ixs];
}

/** Lamports a transaction pays on top of the base fee: price × requested units, rounded up. */
export function priorityLamports(microLamports: number, units: number): number {
  return Math.ceil((microLamports * units) / 1_000_000);
}

/** Units a transaction asks for when it doesn't set a limit (the network default). */
export const DEFAULT_UNIT_LIMIT = 200_000;
