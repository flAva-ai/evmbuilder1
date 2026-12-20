/**
 * What it costs to deploy a Solana program with the upgradeable loader.
 *
 * Rent is not hard-coded: the network sets the per-byte rate (and it has been under review for a
 * reduction), so the caller passes in the live `getMinimumBalanceForRentExemption` for each account size.
 */
export const MAX_PROGRAM_BYTES = 10 * 1024 * 1024;
export const PROGRAM_ACCOUNT_BYTES = 36; // the small account holding the programdata address
export const PROGRAMDATA_HEADER_BYTES = 45; // programdata metadata before the program bytes
export const BUFFER_HEADER_BYTES = 37; // buffer metadata before the program bytes
export const BASE_FEE_LAMPORTS = 5000; // per signature
export const WRITE_CHUNK_BYTES = 1000; // about how much program data fits in one write transaction
export const SETUP_TRANSACTIONS = 3; // create buffer, deploy, set authority/finalise

export interface DeployCost {
  programBytes: number;
  maxLenBytes: number;
  transactions: number;
  lamports: {
    /** Rent for the small program account. Stays locked while the program exists. */
    programAccountRent: number;
    /** Rent for the program data account (sized to maxLen). Stays locked while the program exists. */
    programDataRent: number;
    /** Temporary buffer rent: paid up front and refunded when the deploy completes. */
    bufferRent: number;
    /** Network fees for the deploy transactions (excludes optional priority fees). */
    fees: number;
    /** What the deployer wallet permanently parts with (rent stays recoverable by closing the program). */
    netCost: number;
    /** What the wallet must hold at the peak, before the buffer refund arrives. */
    peakBalance: number;
  };
}

export function transactionCount(programBytes: number): number {
  return Math.ceil(programBytes / WRITE_CHUNK_BYTES) + SETUP_TRANSACTIONS;
}

export function validateSizes(programBytes: unknown, maxLenBytes: unknown): { programBytes: number; maxLenBytes: number } {
  const p = Number(programBytes);
  if (!Number.isInteger(p) || p < 1 || p > MAX_PROGRAM_BYTES) throw new RangeError(`Program size must be between 1 and ${MAX_PROGRAM_BYTES} bytes.`);
  const m = maxLenBytes === undefined || maxLenBytes === null || maxLenBytes === "" ? p : Number(maxLenBytes);
  if (!Number.isInteger(m) || m < p || m > MAX_PROGRAM_BYTES) throw new RangeError("Max length must be at least the program size and at most 10 MiB.");
  return { programBytes: p, maxLenBytes: m };
}

/** `rentFor(size)` returns the rent-exempt minimum in lamports for an account of that many bytes. */
export async function computeDeployCost(programBytes: number, maxLenBytes: number, rentFor: (size: number) => Promise<number>): Promise<DeployCost> {
  const [programAccountRent, programDataRent, bufferRent] = await Promise.all([
    rentFor(PROGRAM_ACCOUNT_BYTES),
    rentFor(PROGRAMDATA_HEADER_BYTES + maxLenBytes),
    rentFor(BUFFER_HEADER_BYTES + programBytes),
  ]);
  const transactions = transactionCount(programBytes);
  const fees = transactions * BASE_FEE_LAMPORTS;
  return {
    programBytes,
    maxLenBytes,
    transactions,
    lamports: {
      programAccountRent,
      programDataRent,
      bufferRent,
      fees,
      netCost: programAccountRent + programDataRent + fees,
      peakBalance: programAccountRent + programDataRent + bufferRent + fees,
    },
  };
}
