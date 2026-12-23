import {
  ComputeBudgetProgram,
  PublicKey,
  SystemProgram,
  SYSVAR_CLOCK_PUBKEY,
  SYSVAR_RENT_PUBKEY,
  TransactionInstruction,
} from "@solana/web3.js";

/**
 * Instructions for the BPF Upgradeable Loader (loader-v3), the program that owns every deployed
 * Anchor program. Layouts follow `UpgradeableLoaderInstruction` (bincode: u32 variant tags, u64 lengths).
 */
export const LOADER_V3 = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");

export const BUFFER_HEADER_BYTES = 37;
export const PROGRAM_ACCOUNT_BYTES = 36;
export const PROGRAMDATA_HEADER_BYTES = 45;
/** Program bytes per Write transaction (a transaction is capped at 1232 bytes). */
export const WRITE_CHUNK_BYTES = 900;

/** Browser Buffer polyfills lack writeBigUInt64LE / readBigUInt64LE, so do it with two u32 halves. */
function putU64(b: Buffer, offset: number, value: number | bigint) {
  const v = BigInt(value);
  const mask = BigInt(0xffffffff);
  b.writeUInt32LE(Number(v & mask), offset);
  b.writeUInt32LE(Number((v >> BigInt(32)) & mask), offset + 4);
}
function getU64(b: Buffer, offset: number): bigint {
  return BigInt(b.readUInt32LE(offset)) | (BigInt(b.readUInt32LE(offset + 4)) * BigInt(0x100000000));
}

const tag = (n: number, extra = 0) => {
  const b = Buffer.alloc(4 + extra);
  b.writeUInt32LE(n, 0);
  return b;
};

export function programDataAddress(programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([programId.toBuffer()], LOADER_V3)[0];
}

/** Creates the buffer account (owned by the loader) and marks `authority` as its authority. */
export function createBufferInstructions(payer: PublicKey, buffer: PublicKey, authority: PublicKey, lamports: number, programLen: number): TransactionInstruction[] {
  return [
    SystemProgram.createAccount({ fromPubkey: payer, newAccountPubkey: buffer, lamports, space: BUFFER_HEADER_BYTES + programLen, programId: LOADER_V3 }),
    new TransactionInstruction({
      programId: LOADER_V3,
      keys: [
        { pubkey: buffer, isSigner: false, isWritable: true },
        { pubkey: authority, isSigner: false, isWritable: false },
      ],
      data: tag(0),
    }),
  ];
}

/** Write { offset: u32, bytes: Vec<u8> } */
export function writeInstruction(buffer: PublicKey, authority: PublicKey, offset: number, bytes: Uint8Array): TransactionInstruction {
  const data = Buffer.alloc(4 + 4 + 8 + bytes.length);
  data.writeUInt32LE(1, 0);
  data.writeUInt32LE(offset, 4);
  putU64(data, 8, bytes.length);
  Buffer.from(bytes).copy(data, 16);
  return new TransactionInstruction({
    programId: LOADER_V3,
    keys: [
      { pubkey: buffer, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: false },
    ],
    data,
  });
}

/** First deploy: create the (tiny) program account and turn the buffer into program + programdata. */
export function deployInstructions(
  payer: PublicKey,
  programId: PublicKey,
  buffer: PublicKey,
  authority: PublicKey,
  programAccountLamports: number,
  maxDataLen: number,
): TransactionInstruction[] {
  const data = tag(2, 8);
  putU64(data, 4, maxDataLen);
  return [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    SystemProgram.createAccount({ fromPubkey: payer, newAccountPubkey: programId, lamports: programAccountLamports, space: PROGRAM_ACCOUNT_BYTES, programId: LOADER_V3 }),
    new TransactionInstruction({
      programId: LOADER_V3,
      keys: [
        { pubkey: payer, isSigner: true, isWritable: true },
        { pubkey: programDataAddress(programId), isSigner: false, isWritable: true },
        { pubkey: programId, isSigner: false, isWritable: true },
        { pubkey: buffer, isSigner: false, isWritable: true },
        { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
        { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: authority, isSigner: true, isWritable: false },
      ],
      data,
    }),
  ];
}

/** Redeploy: swap the buffer's bytes into an existing program. Leftover buffer rent goes to `spill`. */
export function upgradeInstructions(programId: PublicKey, buffer: PublicKey, authority: PublicKey, spill: PublicKey): TransactionInstruction[] {
  return [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    new TransactionInstruction({
      programId: LOADER_V3,
      keys: [
        { pubkey: programDataAddress(programId), isSigner: false, isWritable: true },
        { pubkey: programId, isSigner: false, isWritable: true },
        { pubkey: buffer, isSigner: false, isWritable: true },
        { pubkey: spill, isSigner: false, isWritable: true },
        { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
        { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
        { pubkey: authority, isSigner: true, isWritable: false },
      ],
      data: tag(3),
    }),
  ];
}

/** ExtendProgram { additional_bytes: u32 }: grows programdata so a larger build fits. */
export function extendProgramInstruction(programId: PublicKey, payer: PublicKey, additionalBytes: number): TransactionInstruction {
  const data = tag(6, 4);
  data.writeUInt32LE(additionalBytes, 4);
  return new TransactionInstruction({
    programId: LOADER_V3,
    keys: [
      { pubkey: programDataAddress(programId), isSigner: false, isWritable: true },
      { pubkey: programId, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: payer, isSigner: true, isWritable: true },
    ],
    data,
  });
}

/** Close a buffer and send its lamports to `recipient`. */
export function closeBufferInstruction(buffer: PublicKey, recipient: PublicKey, authority: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: LOADER_V3,
    keys: [
      { pubkey: buffer, isSigner: false, isWritable: true },
      { pubkey: recipient, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: false },
    ],
    data: tag(5),
  });
}

/** Parses a loader-v3 account header: type tag, and for programdata the upgrade authority and size. */
export function parseProgramDataHeader(data: Uint8Array): { slot: bigint; authority: PublicKey | null } | null {
  const b = Buffer.from(data);
  if (b.length < PROGRAMDATA_HEADER_BYTES || b.readUInt32LE(0) !== 3) return null;
  const slot = getU64(b, 4);
  const hasAuth = b[12] === 1;
  return { slot, authority: hasAuth ? new PublicKey(b.subarray(13, 45)) : null };
}

/** Parses a buffer account header: type tag 1, optional authority. */
export function parseBufferHeader(data: Uint8Array): { authority: PublicKey | null } | null {
  const b = Buffer.from(data);
  if (b.length < BUFFER_HEADER_BYTES || b.readUInt32LE(0) !== 1) return null;
  return { authority: b[4] === 1 ? new PublicKey(b.subarray(5, 37)) : null };
}

/** Program account: tag 2 then the programdata address. */
export function parseProgramAccount(data: Uint8Array): { programData: PublicKey } | null {
  const b = Buffer.from(data);
  if (b.length < PROGRAM_ACCOUNT_BYTES || b.readUInt32LE(0) !== 2) return null;
  return { programData: new PublicKey(b.subarray(4, 36)) };
}

/** SetAuthority: hand the upgrade authority to `newAuthority`, or make the program immutable when it is null. The new authority doesn't sign, so a wrong address is unrecoverable. */
export function setUpgradeAuthorityInstruction(programId: PublicKey, current: PublicKey, newAuthority: PublicKey | null): TransactionInstruction {
  const keys = [
    { pubkey: programDataAddress(programId), isSigner: false, isWritable: true },
    { pubkey: current, isSigner: true, isWritable: false },
  ];
  if (newAuthority) keys.push({ pubkey: newAuthority, isSigner: false, isWritable: false });
  return new TransactionInstruction({ programId: LOADER_V3, keys, data: tag(4) });
}

/** SetAuthorityChecked: like SetAuthority, but the new authority must sign too, which proves its key is held by someone. */
export function setUpgradeAuthorityCheckedInstruction(programId: PublicKey, current: PublicKey, newAuthority: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: LOADER_V3,
    keys: [
      { pubkey: programDataAddress(programId), isSigner: false, isWritable: true },
      { pubkey: current, isSigner: true, isWritable: false },
      { pubkey: newAuthority, isSigner: true, isWritable: false },
    ],
    data: tag(7),
  });
}

/** Close a program for good: its programdata rent goes to `recipient`. The program ID can never be reused. */
export function closeProgramInstruction(programId: PublicKey, recipient: PublicKey, authority: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: LOADER_V3,
    keys: [
      { pubkey: programDataAddress(programId), isSigner: false, isWritable: true },
      { pubkey: recipient, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: false },
      { pubkey: programId, isSigner: false, isWritable: true },
    ],
    data: tag(5),
  });
}
