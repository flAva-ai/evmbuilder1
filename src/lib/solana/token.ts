import { Keypair, PublicKey, SystemProgram, TransactionInstruction, type Connection } from "@solana/web3.js";
import { sendInstructions, simulateInstructions, type SolSimulation, type WalletSigner } from "./deploy";

/** Create a standard SPL token (original Token program) with the instructions hand-encoded, so no extra libraries are needed. */

export const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const METADATA_PROGRAM = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
export const MINT_BYTES = 82;

export interface TokenParams {
  name: string;
  symbol: string;
  /** Link to the token's JSON (image, description). Optional. */
  uri: string;
  decimals: number;
  /** Whole tokens minted to the creator. */
  supply: string;
  revokeMint: boolean;
  revokeFreeze: boolean;
}

export function tokenProblems(p: TokenParams): string[] {
  const out: string[] = [];
  if (!p.name.trim()) out.push("Give the token a name.");
  if (new TextEncoder().encode(p.name).length > 32) out.push("The name can be at most 32 bytes.");
  if (!p.symbol.trim()) out.push("Give the token a symbol.");
  if (new TextEncoder().encode(p.symbol).length > 10) out.push("The symbol can be at most 10 bytes.");
  if (p.uri && (new TextEncoder().encode(p.uri).length > 200 || !/^(https?|ipfs|ar):\/\//.test(p.uri))) out.push("The metadata link must start with https://, ipfs:// or ar:// and be under 200 bytes.");
  if (!Number.isInteger(p.decimals) || p.decimals < 0 || p.decimals > 9) out.push("Decimals must be between 0 and 9.");
  if (!/^\d{1,15}$/.test(p.supply)) out.push("Supply must be a whole number.");
  else if (BigInt(p.supply) * BigInt(10) ** BigInt(p.decimals) > BigInt("18446744073709551615")) out.push("That supply is too large for the token's decimals (the maximum is 18,446,744,073,709,551,615 base units).");
  return out;
}

const u64 = (v: bigint) => {
  const b = Buffer.alloc(8);
  b.writeUInt32LE(Number(v & BigInt(0xffffffff)), 0);
  b.writeUInt32LE(Number((v >> BigInt(32)) & BigInt(0xffffffff)), 4);
  return b;
};
const str = (s: string) => {
  const bytes = Buffer.from(s, "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(bytes.length, 0);
  return Buffer.concat([len, bytes]);
};

export const ataAddress = (owner: PublicKey, mint: PublicKey) => PublicKey.findProgramAddressSync([owner.toBuffer(), TOKEN_PROGRAM.toBuffer(), mint.toBuffer()], ATA_PROGRAM)[0];
export const metadataAddress = (mint: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("metadata"), METADATA_PROGRAM.toBuffer(), mint.toBuffer()], METADATA_PROGRAM)[0];

/** InitializeMint2 (index 20): decimals, mint authority, optional freeze authority. */
export function initializeMint2(mint: PublicKey, decimals: number, mintAuthority: PublicKey, freezeAuthority: PublicKey | null): TransactionInstruction {
  const data = Buffer.concat([Buffer.from([20, decimals]), mintAuthority.toBuffer(), Buffer.from([freezeAuthority ? 1 : 0]), freezeAuthority ? freezeAuthority.toBuffer() : Buffer.alloc(32)]);
  return new TransactionInstruction({ programId: TOKEN_PROGRAM, keys: [{ pubkey: mint, isSigner: false, isWritable: true }], data });
}

/** Associated token account, created only if it doesn't exist (CreateIdempotent). */
export function createAtaIdempotent(payer: PublicKey, owner: PublicKey, mint: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: ATA_PROGRAM,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ataAddress(owner, mint), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
}

export function mintTo(mint: PublicKey, dest: PublicKey, authority: PublicKey, amount: bigint): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM,
    keys: [
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: dest, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: false },
    ],
    data: Buffer.concat([Buffer.from([7]), u64(amount)]),
  });
}

/** SetAuthority with no new authority: 0 = mint tokens, 1 = freeze account. This is permanent. */
export function revokeAuthority(mint: PublicKey, current: PublicKey, kind: "mint" | "freeze"): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM,
    keys: [
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: current, isSigner: true, isWritable: false },
    ],
    data: Buffer.from([6, kind === "mint" ? 0 : 1, 0]),
  });
}

/** Metaplex Token Metadata CreateMetadataAccountV3 (index 33): name, symbol and link shown by wallets and explorers. */
export function createMetadataV3(mint: PublicKey, authority: PublicKey, payer: PublicKey, p: Pick<TokenParams, "name" | "symbol" | "uri">): TransactionInstruction {
  const data = Buffer.concat([
    Buffer.from([33]),
    str(p.name),
    str(p.symbol),
    str(p.uri),
    Buffer.from([0, 0]), // seller_fee_basis_points u16
    Buffer.from([0]), // creators: None
    Buffer.from([0]), // collection: None
    Buffer.from([0]), // uses: None
    Buffer.from([1]), // is_mutable
    Buffer.from([0]), // collection_details: None
  ]);
  return new TransactionInstruction({
    programId: METADATA_PROGRAM,
    keys: [
      { pubkey: metadataAddress(mint), isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: authority, isSigner: true, isWritable: false },
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: authority, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}

export interface LaunchResult {
  mint: string;
  account: string;
  signatures: string[];
}

/** Creates the mint, mints the supply to the wallet, adds metadata, then (optionally) revokes authorities. */
function launchInstructions(me: PublicKey, mint: PublicKey, rent: number, p: TokenParams) {
  const amount = BigInt(p.supply) * BigInt(10) ** BigInt(p.decimals);
  const ata = ataAddress(me, mint);
  return [
    SystemProgram.createAccount({ fromPubkey: me, newAccountPubkey: mint, lamports: rent, space: MINT_BYTES, programId: TOKEN_PROGRAM }),
    initializeMint2(mint, p.decimals, me, me),
    createAtaIdempotent(me, me, mint),
    ...(amount > BigInt(0) ? [mintTo(mint, ata, me, amount)] : []),
    createMetadataV3(mint, me, me, p),
  ];
}

/** Dry-runs the token creation transaction; nothing is signed or sent. */
export async function simulateLaunch(conn: Connection, me: PublicKey, p: TokenParams): Promise<SolSimulation | null> {
  const rent = await conn.getMinimumBalanceForRentExemption(MINT_BYTES);
  return simulateInstructions(conn, me, launchInstructions(me, Keypair.generate().publicKey, rent, p));
}

export async function launchToken(conn: Connection, wallet: WalletSigner, p: TokenParams, onStep?: (label: string) => void): Promise<LaunchResult> {
  const me = wallet.publicKey;
  const mintKp = Keypair.generate();
  const rent = await conn.getMinimumBalanceForRentExemption(MINT_BYTES);
  const ata = ataAddress(me, mintKp.publicKey);
  const sigs: string[] = [];

  onStep?.("Creating the token…");
  const create = launchInstructions(me, mintKp.publicKey, rent, p);
  sigs.push(await sendInstructions(conn, wallet, create, [mintKp]));

  const revoke = [...(p.revokeMint ? [revokeAuthority(mintKp.publicKey, me, "mint")] : []), ...(p.revokeFreeze ? [revokeAuthority(mintKp.publicKey, me, "freeze")] : [])];
  if (revoke.length) {
    onStep?.("Revoking authorities…");
    sigs.push(await sendInstructions(conn, wallet, revoke));
  }
  return { mint: mintKp.publicKey.toBase58(), account: ata.toBase58(), signatures: sigs };
}
