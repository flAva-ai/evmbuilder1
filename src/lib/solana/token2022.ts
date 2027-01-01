import { Keypair, PublicKey, SystemProgram, TransactionInstruction, type Connection } from "@solana/web3.js";
import { u64le } from "./bytes";
import { sendInstructions, simulateInstructions, type SolSimulation, type WalletSigner } from "./deploy";
import { ATA_PROGRAM, initializeMint2 as initMint2Legacy } from "./token";

/**
 * Token-2022 ("Token Extensions") tokens with the instructions hand-encoded.
 * Offers: a transfer fee, non-transferable ("soulbound") tokens, and a name/symbol/link stored on the mint itself.
 */

export const TOKEN_2022_PROGRAM = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

const BASE_MINT_LEN = 165; // a mint with extensions is padded to the size of a token account
const ACCOUNT_TYPE_LEN = 1;
const TLV_HEADER = 4;
const EXT_LEN = { transferFee: 108, nonTransferable: 0, metadataPointer: 64 } as const;

export interface Token2022Params {
  name: string;
  symbol: string;
  /** Link to the token's JSON (image, description). Optional. */
  uri: string;
  decimals: number;
  /** Whole tokens minted to the creator. */
  supply: string;
  revokeMint: boolean;
  revokeFreeze: boolean;
  /** Fee on every transfer, in basis points (100 = 1%). 0 = no fee extension. */
  transferFeeBps: number;
  /** Largest fee one transfer can pay, in whole tokens. Empty = no cap. */
  transferFeeMax: string;
  /** Holders can never move the token (a badge or membership). */
  nonTransferable: boolean;
}

const enc = new TextEncoder();
const U64_MAX = BigInt("18446744073709551615");

export function token2022Problems(p: Token2022Params): string[] {
  const out: string[] = [];
  if (!p.name.trim()) out.push("Give the token a name.");
  if (!p.symbol.trim()) out.push("Give the token a symbol.");
  if (enc.encode(p.name).length > 32) out.push("The name can be at most 32 bytes.");
  if (enc.encode(p.symbol).length > 10) out.push("The symbol can be at most 10 bytes.");
  if (p.uri && (enc.encode(p.uri).length > 200 || !/^(https?|ipfs|ar):\/\//.test(p.uri))) out.push("The metadata link must start with https://, ipfs:// or ar:// and be under 200 bytes.");
  if (!Number.isInteger(p.decimals) || p.decimals < 0 || p.decimals > 9) out.push("Decimals must be between 0 and 9.");
  if (!/^\d{1,15}$/.test(p.supply)) out.push("Supply must be a whole number.");
  else if (Number.isInteger(p.decimals) && p.decimals >= 0 && p.decimals <= 9 && BigInt(p.supply) * BigInt(10) ** BigInt(p.decimals) > U64_MAX) out.push("That supply is too large for the token's decimals.");
  if (!Number.isInteger(p.transferFeeBps) || p.transferFeeBps < 0 || p.transferFeeBps > 10000) out.push("The transfer fee must be between 0% and 100%.");
  if (p.transferFeeBps > 0 && p.transferFeeMax.trim() !== "" && !/^\d{1,15}$/.test(p.transferFeeMax.trim())) out.push("The fee cap must be a whole number of tokens, or empty for no cap.");
  if (p.nonTransferable && p.transferFeeBps > 0) out.push("A token that can't be transferred can't charge a transfer fee. Pick one.");
  return out;
}

/** Fee cap in base units (no cap = the largest value). */
export function feeCapBaseUnits(p: Pick<Token2022Params, "transferFeeMax" | "decimals">): bigint {
  const t = p.transferFeeMax.trim();
  if (t === "") return U64_MAX;
  const v = BigInt(t) * BigInt(10) ** BigInt(p.decimals);
  return v > U64_MAX ? U64_MAX : v;
}

/** Bytes the mint account is created with: the fixed extensions only. The metadata extension grows it afterwards. */
export function mintSpace(p: Pick<Token2022Params, "transferFeeBps" | "nonTransferable">): number {
  let n = BASE_MINT_LEN + ACCOUNT_TYPE_LEN + TLV_HEADER + EXT_LEN.metadataPointer;
  if (p.transferFeeBps > 0) n += TLV_HEADER + EXT_LEN.transferFee;
  if (p.nonTransferable) n += TLV_HEADER + EXT_LEN.nonTransferable;
  return n;
}

/** Bytes the on-mint metadata takes: update authority, mint, three strings and an empty list of extras. */
export function metadataSpace(p: Pick<Token2022Params, "name" | "symbol" | "uri">): number {
  return TLV_HEADER + 32 + 32 + 4 + enc.encode(p.name).length + 4 + enc.encode(p.symbol).length + 4 + enc.encode(p.uri).length + 4;
}

const u16 = (n: number) => {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n, 0);
  return b;
};
const u64 = u64le;
const str = (s: string) => {
  const bytes = Buffer.from(s, "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(bytes.length, 0);
  return Buffer.concat([len, bytes]);
};
const coption = (k: PublicKey | null) => (k ? Buffer.concat([Buffer.from([1]), k.toBuffer()]) : Buffer.concat([Buffer.from([0]), Buffer.alloc(32)]));

export const ataAddress2022 = (owner: PublicKey, mint: PublicKey) => PublicKey.findProgramAddressSync([owner.toBuffer(), TOKEN_2022_PROGRAM.toBuffer(), mint.toBuffer()], ATA_PROGRAM)[0];

/** TransferFeeExtension (26) / InitializeTransferFeeConfig (0). */
export function initializeTransferFeeConfig(mint: PublicKey, configAuthority: PublicKey | null, withdrawAuthority: PublicKey | null, bps: number, maxFee: bigint): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_2022_PROGRAM,
    keys: [{ pubkey: mint, isSigner: false, isWritable: true }],
    data: Buffer.concat([Buffer.from([26, 0]), coption(configAuthority), coption(withdrawAuthority), u16(bps), u64(maxFee)]),
  });
}

/** InitializeNonTransferableMint (32). */
export function initializeNonTransferableMint(mint: PublicKey): TransactionInstruction {
  return new TransactionInstruction({ programId: TOKEN_2022_PROGRAM, keys: [{ pubkey: mint, isSigner: false, isWritable: true }], data: Buffer.from([32]) });
}

/** MetadataPointerExtension (39) / Initialize (0): the mint says its metadata lives on the mint itself. */
export function initializeMetadataPointer(mint: PublicKey, authority: PublicKey | null, metadata: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_2022_PROGRAM,
    keys: [{ pubkey: mint, isSigner: false, isWritable: true }],
    data: Buffer.concat([Buffer.from([39, 0]), authority ? authority.toBuffer() : Buffer.alloc(32), metadata.toBuffer()]),
  });
}

/** InitializeMint2 for the Token-2022 program (same layout as the original program). */
export function initializeMint2(mint: PublicKey, decimals: number, mintAuthority: PublicKey, freezeAuthority: PublicKey | null): TransactionInstruction {
  const ix = initMint2Legacy(mint, decimals, mintAuthority, freezeAuthority);
  return new TransactionInstruction({ programId: TOKEN_2022_PROGRAM, keys: ix.keys, data: ix.data });
}

/** spl-token-metadata-interface "initialize": name, symbol and link stored on the mint. */
const METADATA_INITIALIZE = Buffer.from([210, 225, 30, 162, 88, 184, 77, 141]);
export function initializeTokenMetadata(mint: PublicKey, updateAuthority: PublicKey, mintAuthority: PublicKey, name: string, symbol: string, uri: string): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_2022_PROGRAM,
    keys: [
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: updateAuthority, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: mintAuthority, isSigner: true, isWritable: false },
    ],
    data: Buffer.concat([METADATA_INITIALIZE, str(name), str(symbol), str(uri)]),
  });
}

export function createAtaIdempotent2022(payer: PublicKey, owner: PublicKey, mint: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: ATA_PROGRAM,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ataAddress2022(owner, mint), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_2022_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
}

export function mintTo2022(mint: PublicKey, dest: PublicKey, authority: PublicKey, amount: bigint): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_2022_PROGRAM,
    keys: [
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: dest, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: false },
    ],
    data: Buffer.concat([Buffer.from([7]), u64(amount)]),
  });
}

export function revokeAuthority2022(mint: PublicKey, current: PublicKey, kind: "mint" | "freeze"): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_2022_PROGRAM,
    keys: [
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: current, isSigner: true, isWritable: false },
    ],
    data: Buffer.from([6, kind === "mint" ? 0 : 1, 0]),
  });
}

/**
 * Everything in one transaction: create the account, switch the extensions on, initialise the mint, write the
 * metadata, mint the supply. Extensions must be set up before InitializeMint2 and the metadata after it.
 */
export function token2022Instructions(me: PublicKey, mint: PublicKey, rentLamports: number, p: Token2022Params): TransactionInstruction[] {
  const amount = BigInt(p.supply) * BigInt(10) ** BigInt(p.decimals);
  const ixs: TransactionInstruction[] = [
    SystemProgram.createAccount({ fromPubkey: me, newAccountPubkey: mint, lamports: rentLamports, space: mintSpace(p), programId: TOKEN_2022_PROGRAM }),
    initializeMetadataPointer(mint, me, mint),
  ];
  if (p.nonTransferable) ixs.push(initializeNonTransferableMint(mint));
  if (p.transferFeeBps > 0) ixs.push(initializeTransferFeeConfig(mint, me, me, p.transferFeeBps, feeCapBaseUnits(p)));
  ixs.push(initializeMint2(mint, p.decimals, me, p.revokeFreeze ? null : me));
  ixs.push(initializeTokenMetadata(mint, me, me, p.name, p.symbol, p.uri));
  ixs.push(createAtaIdempotent2022(me, me, mint));
  if (amount > BigInt(0)) ixs.push(mintTo2022(mint, ataAddress2022(me, mint), me, amount));
  return ixs;
}

async function rentFor(conn: Connection, p: Token2022Params): Promise<number> {
  // The account is created at the fixed size but must already hold the rent for its final size (metadata included).
  return conn.getMinimumBalanceForRentExemption(mintSpace(p) + metadataSpace(p));
}

export async function simulateLaunch2022(conn: Connection, me: PublicKey, p: Token2022Params): Promise<SolSimulation | null> {
  return simulateInstructions(conn, me, token2022Instructions(me, Keypair.generate().publicKey, await rentFor(conn, p), p));
}

export interface Launch2022Result {
  mint: string;
  account: string;
  signatures: string[];
}

export async function launchToken2022(conn: Connection, wallet: WalletSigner, p: Token2022Params, onStep?: (label: string) => void, priority?: number): Promise<Launch2022Result> {
  const problems = token2022Problems(p);
  if (problems.length) throw new Error(problems[0]);
  const me = wallet.publicKey;
  const mintKp = Keypair.generate();
  const sigs: string[] = [];
  onStep?.("Creating the token…");
  sigs.push(await sendInstructions(conn, wallet, token2022Instructions(me, mintKp.publicKey, await rentFor(conn, p), p), [mintKp], priority));
  if (p.revokeMint) {
    onStep?.("Revoking the mint authority…");
    sigs.push(await sendInstructions(conn, wallet, [revokeAuthority2022(mintKp.publicKey, me, "mint")], [], priority));
  }
  return { mint: mintKp.publicKey.toBase58(), account: ataAddress2022(me, mintKp.publicKey).toBase58(), signatures: sigs };
}
