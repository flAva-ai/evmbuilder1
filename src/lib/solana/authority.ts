import type { Connection, PublicKey } from "@solana/web3.js";
import { PublicKey as Key } from "@solana/web3.js";
import { PROGRAMDATA_HEADER_BYTES, parseProgramAccount, parseProgramDataHeader, programDataAddress } from "./loader-v3";

export interface ProgramStatus {
  programId: string;
  programData: string;
  /** Null when the program is immutable. */
  authority: string | null;
  lastDeploySlot: number;
  /** Bytes of program code. */
  size: number;
  /** Lamports held by programdata. */
  rent: number;
}

export type ProgramLookup = { ok: true; status: ProgramStatus } | { ok: false; reason: string };

/** Reads who can upgrade a program. Works for any program on the upgradeable loader. */
export async function readProgramStatus(conn: Connection, programId: PublicKey): Promise<ProgramLookup> {
  const acct = await conn.getAccountInfo(programId, "confirmed");
  if (!acct) return { ok: false, reason: "No account at that address on this network. Check the address and the network." };
  const prog = parseProgramAccount(acct.data);
  if (!prog) return { ok: false, reason: "That account isn't an upgradeable program (it may be a regular account, or a program deployed with the old non-upgradeable loader, which can't be changed)." };
  const pd = await conn.getAccountInfo(prog.programData, "confirmed");
  if (!pd) return { ok: false, reason: "This program has been closed. Its ID can't be reused." };
  const head = parseProgramDataHeader(pd.data);
  if (!head) return { ok: false, reason: "The program's data account couldn't be read." };
  return {
    ok: true,
    status: {
      programId: programId.toBase58(),
      programData: (prog.programData ?? programDataAddress(programId)).toBase58(),
      authority: head.authority ? head.authority.toBase58() : null,
      lastDeploySlot: Number(head.slot),
      size: pd.data.length - PROGRAMDATA_HEADER_BYTES,
      rent: pd.lamports,
    },
  };
}

export function isValidKey(s: string): boolean {
  try {
    return new Key(s.trim()).toBase58() === s.trim();
  } catch {
    return false;
  }
}
