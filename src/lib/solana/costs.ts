import { BUFFER_HEADER_BYTES, PROGRAMDATA_HEADER_BYTES, PROGRAM_ACCOUNT_BYTES } from "./loader-v3";

/** Rent-exempt minimum: (128-byte account overhead + data) × 3,480 lamports/byte-year × 2 years. Same on every cluster today. */
export const LAMPORTS_PER_BYTE = 6960;
export const ACCOUNT_OVERHEAD = 128;
export const MAX_PROGRAM_BYTES = 10 * 1024 * 1024;
export const LAMPORTS_PER_SOL = 1_000_000_000;

export const rentFor = (dataBytes: number) => (ACCOUNT_OVERHEAD + dataBytes) * LAMPORTS_PER_BYTE;
export const sol = (lamports: number, digits = 4) => (lamports / LAMPORTS_PER_SOL).toFixed(digits).replace(/0+$/, "").replace(/\.$/, "") || "0";

export interface ProgramCost {
  programBytes: number;
  /** Reserved space in the program data account. */
  reservedBytes: number;
  programAccountRent: number;
  programDataRent: number;
  bufferRent: number;
  /** Locked as rent after deploying (recoverable by closing the program). */
  locked: number;
  /** Needed in the wallet at the peak: buffer and final program data exist together. */
  peak: number;
  /** Signatures: one write per ~900 bytes plus create/deploy. */
  transactions: number;
  fees: number;
  overLimit: boolean;
}

export function programCost(programBytes: number, headroom = false): ProgramCost {
  const reservedBytes = headroom ? programBytes * 2 : programBytes;
  const programAccountRent = rentFor(PROGRAM_ACCOUNT_BYTES);
  const programDataRent = rentFor(PROGRAMDATA_HEADER_BYTES + reservedBytes);
  const bufferRent = rentFor(BUFFER_HEADER_BYTES + programBytes);
  const transactions = Math.ceil(programBytes / 900) + 3;
  const fees = transactions * 5000;
  return {
    programBytes,
    reservedBytes,
    programAccountRent,
    programDataRent,
    bufferRent,
    locked: programAccountRent + programDataRent,
    peak: bufferRent + programAccountRent + programDataRent + fees,
    transactions,
    fees,
    overLimit: reservedBytes > MAX_PROGRAM_BYTES,
  };
}

export interface SizeTip {
  tone: "warn" | "info";
  text: string;
}

export function sizeTips(programBytes: number | null, accountSizes: Record<string, number>): SizeTip[] {
  const tips: SizeTip[] = [];
  if (programBytes !== null) {
    if (programBytes > MAX_PROGRAM_BYTES) tips.push({ tone: "warn", text: "Over the 10 MiB program limit. It can't be deployed as is." });
    else if (programBytes > 1_000_000) tips.push({ tone: "warn", text: "Over 1 MB is large for an Anchor program. Check for unused dependencies and build with `--release` (the default for `anchor build`)." });
    tips.push({ tone: "info", text: "Smaller binaries cost less rent and deploy faster. `opt-level = \"z\"`, `lto = \"fat\"` and `codegen-units = 1` in `[profile.release]` usually trim it." });
  }
  for (const [n, s] of Object.entries(accountSizes)) {
    if (s > 10240) tips.push({ tone: "warn", text: `${n} is ${s} bytes. Accounts created inside an instruction are capped at 10,240 bytes; use realloc or split the data.` });
    else if (s > 1024) tips.push({ tone: "info", text: `${n} is ${s} bytes (${sol(rentFor(s), 5)} SOL rent each). Every user that creates one locks that amount.` });
  }
  return tips;
}
