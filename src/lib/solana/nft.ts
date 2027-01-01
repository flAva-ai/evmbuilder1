import { Keypair, PublicKey, SystemProgram, TransactionInstruction, type Connection } from "@solana/web3.js";
import { u64le } from "./bytes";
import { sendInstructions, simulateInstructions, type SolSimulation, type WalletSigner } from "./deploy";
import { MINT_BYTES, METADATA_PROGRAM, TOKEN_PROGRAM, ataAddress, createAtaIdempotent, initializeMint2, metadataAddress, mintTo } from "./token";

/**
 * Metaplex Token Metadata NFTs with the instructions hand-encoded (no extra libraries), the same way the token launcher works.
 * Creates the classic "master edition" NFT: a mint with 0 decimals and a supply of exactly 1, whose mint authority is
 * handed to the master edition so no second copy can ever be made.
 */

export type NftKind = "nft" | "collection";

export interface NftParams {
  kind: NftKind;
  name: string;
  symbol: string;
  /** Link to the JSON with the image, description and attributes. */
  uri: string;
  /** Royalty in basis points (100 = 1%). */
  royaltyBps: number;
  /** For kind "nft": a collection this wallet already controls. Empty for none. */
  collectionMint: string;
  /** Whether the update authority can change the name, link and royalty later. */
  isMutable: boolean;
}

const enc = new TextEncoder();

export function nftProblems(p: NftParams): string[] {
  const out: string[] = [];
  if (!p.name.trim()) out.push("Give it a name.");
  if (enc.encode(p.name).length > 32) out.push("The name can be at most 32 bytes.");
  if (enc.encode(p.symbol).length > 10) out.push("The symbol can be at most 10 bytes.");
  if (!p.uri.trim()) out.push("Add the metadata link. Wallets get the image and description from it.");
  else if (enc.encode(p.uri).length > 200 || !/^(https?|ipfs|ar):\/\//.test(p.uri)) out.push("The metadata link must start with https://, ipfs:// or ar:// and be under 200 bytes.");
  if (!Number.isInteger(p.royaltyBps) || p.royaltyBps < 0 || p.royaltyBps > 10000) out.push("Royalty must be between 0% and 100%.");
  if (p.kind === "nft" && p.collectionMint.trim()) {
    try {
      new PublicKey(p.collectionMint.trim());
    } catch {
      out.push("The collection address isn't a valid address.");
    }
  }
  return out;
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

export const masterEditionAddress = (mint: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("metadata"), METADATA_PROGRAM.toBuffer(), mint.toBuffer(), Buffer.from("edition")], METADATA_PROGRAM)[0];

/** CreateMetadataAccountV3 (33) with one creator (the wallet, 100%, verified because it signs) and an optional unverified collection. */
export function createMetadataAccountV3(o: {
  mint: PublicKey;
  authority: PublicKey;
  payer: PublicKey;
  name: string;
  symbol: string;
  uri: string;
  royaltyBps: number;
  isMutable: boolean;
  creator: PublicKey;
  collection: PublicKey | null;
  /** A "sized" collection NFT starts with size 0. */
  sizedCollection: boolean;
}): TransactionInstruction {
  const data = Buffer.concat([
    Buffer.from([33]),
    str(o.name),
    str(o.symbol),
    str(o.uri),
    u16(o.royaltyBps),
    Buffer.from([1]), // creators: Some
    (() => {
      const n = Buffer.alloc(4);
      n.writeUInt32LE(1, 0);
      return n;
    })(),
    o.creator.toBuffer(),
    Buffer.from([1, 100]), // verified, share
    o.collection ? Buffer.concat([Buffer.from([1, 0]), o.collection.toBuffer()]) : Buffer.from([0]), // collection: Some({ verified: false, key })
    Buffer.from([0]), // uses: None
    Buffer.from([o.isMutable ? 1 : 0]),
    o.sizedCollection ? Buffer.concat([Buffer.from([1, 0]), u64(BigInt(0))]) : Buffer.from([0]), // collection_details: Some(V1 { size: 0 })
  ]);
  return new TransactionInstruction({
    programId: METADATA_PROGRAM,
    keys: [
      { pubkey: metadataAddress(o.mint), isSigner: false, isWritable: true },
      { pubkey: o.mint, isSigner: false, isWritable: false },
      { pubkey: o.authority, isSigner: true, isWritable: false },
      { pubkey: o.payer, isSigner: true, isWritable: true },
      { pubkey: o.authority, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}

/** CreateMasterEditionV3 (17) with max supply 0: this is the only copy. Takes over the mint and freeze authority. */
export function createMasterEditionV3(o: { mint: PublicKey; updateAuthority: PublicKey; mintAuthority: PublicKey; payer: PublicKey }): TransactionInstruction {
  return new TransactionInstruction({
    programId: METADATA_PROGRAM,
    keys: [
      { pubkey: masterEditionAddress(o.mint), isSigner: false, isWritable: true },
      { pubkey: o.mint, isSigner: false, isWritable: true },
      { pubkey: o.updateAuthority, isSigner: true, isWritable: false },
      { pubkey: o.mintAuthority, isSigner: true, isWritable: false },
      { pubkey: o.payer, isSigner: true, isWritable: true },
      { pubkey: metadataAddress(o.mint), isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([Buffer.from([17]), Buffer.from([1]), u64(BigInt(0))]),
  });
}

/** VerifySizedCollectionItem (30): the collection's authority confirms this NFT belongs to it. */
export function verifySizedCollectionItem(o: { mint: PublicKey; collectionAuthority: PublicKey; payer: PublicKey; collectionMint: PublicKey }): TransactionInstruction {
  return new TransactionInstruction({
    programId: METADATA_PROGRAM,
    keys: [
      { pubkey: metadataAddress(o.mint), isSigner: false, isWritable: true },
      { pubkey: o.collectionAuthority, isSigner: true, isWritable: false },
      { pubkey: o.payer, isSigner: true, isWritable: true },
      { pubkey: o.collectionMint, isSigner: false, isWritable: false },
      { pubkey: metadataAddress(o.collectionMint), isSigner: false, isWritable: true },
      { pubkey: masterEditionAddress(o.collectionMint), isSigner: false, isWritable: false },
    ],
    data: Buffer.from([30]),
  });
}

/* ---------- reading a collection's metadata ---------- */

export interface CollectionInfo {
  updateAuthority: string;
  name: string;
  /** True when the collection was created as a sized collection (what this tool makes and what verification needs). */
  sized: boolean;
}

/** Walks a Metadata account far enough to read the update authority, name and whether collection_details is set. */
export function parseMetadata(d: Uint8Array): CollectionInfo | null {
  const b = Buffer.from(d);
  try {
    let o = 0;
    if (b[o++] !== 4) return null; // Key::MetadataV1
    const updateAuthority = new PublicKey(b.subarray(o, o + 32)).toBase58();
    o += 64; // update authority + mint
    const s = () => {
      const n = b.readUInt32LE(o);
      if (n > 1000) throw new Error("bad");
      const v = b.subarray(o + 4, o + 4 + n).toString("utf8").replace(/\0+$/, "");
      o += 4 + n;
      return v;
    };
    const name = s();
    s();
    s();
    o += 2; // seller fee
    if (b[o++] === 1) o += 4 + b.readUInt32LE(o) * 34; // creators
    o += 2; // primary_sale_happened, is_mutable
    if (b[o++] === 1) o += 1; // edition_nonce
    if (b[o++] === 1) o += 1; // token_standard
    if (b[o++] === 1) o += 33; // collection
    if (b[o++] === 1) o += 17; // uses
    const sized = b[o] === 1; // collection_details
    return { updateAuthority, name, sized };
  } catch {
    return null;
  }
}

export type CollectionCheck = { ok: true; info: CollectionInfo } | { ok: false; reason: string };

/** Confirms a collection exists, is sized, and is controlled by this wallet, before anything is minted into it. */
export async function checkCollection(conn: Connection, collectionMint: PublicKey, me: PublicKey): Promise<CollectionCheck> {
  const acct = await conn.getAccountInfo(metadataAddress(collectionMint), "confirmed");
  if (!acct || !acct.owner.equals(METADATA_PROGRAM)) return { ok: false, reason: "That address isn't an NFT or collection on this network (no metadata found). Check the address and the network." };
  const info = parseMetadata(acct.data);
  if (!info) return { ok: false, reason: "That collection's metadata couldn't be read." };
  if (info.updateAuthority !== me.toBase58()) return { ok: false, reason: `Only the collection's update authority (${info.updateAuthority}) can add NFTs to it. Connect that wallet.` };
  if (!info.sized) return { ok: false, reason: "That collection was created without a size counter (an older kind). Flava only adds to collections made with the sized format, which is what it creates." };
  return { ok: true, info };
}

/* ---------- creating ---------- */

export function nftInstructions(me: PublicKey, mint: PublicKey, rent: number, p: NftParams) {
  const collection = p.kind === "nft" && p.collectionMint.trim() ? new PublicKey(p.collectionMint.trim()) : null;
  return [
    SystemProgram.createAccount({ fromPubkey: me, newAccountPubkey: mint, lamports: rent, space: MINT_BYTES, programId: TOKEN_PROGRAM }),
    initializeMint2(mint, 0, me, me),
    createAtaIdempotent(me, me, mint),
    mintTo(mint, ataAddress(me, mint), me, BigInt(1)),
    createMetadataAccountV3({ mint, authority: me, payer: me, name: p.name, symbol: p.symbol, uri: p.uri, royaltyBps: p.royaltyBps, isMutable: p.isMutable, creator: me, collection, sizedCollection: p.kind === "collection" }),
    createMasterEditionV3({ mint, updateAuthority: me, mintAuthority: me, payer: me }),
  ];
}

export interface NftResult {
  mint: string;
  metadata: string;
  account: string;
  signatures: string[];
  /** Whether it was also verified into its collection. */
  verified: boolean;
}

export async function simulateNft(conn: Connection, me: PublicKey, p: NftParams): Promise<SolSimulation | null> {
  const rent = await conn.getMinimumBalanceForRentExemption(MINT_BYTES);
  return simulateInstructions(conn, me, nftInstructions(me, Keypair.generate().publicKey, rent, p));
}

export async function createNft(conn: Connection, wallet: WalletSigner, p: NftParams, onStep?: (label: string) => void, priority?: number): Promise<NftResult> {
  const me = wallet.publicKey;
  const problems = nftProblems(p);
  if (problems.length) throw new Error(problems[0]);
  const collection = p.kind === "nft" && p.collectionMint.trim() ? new PublicKey(p.collectionMint.trim()) : null;
  if (collection) {
    onStep?.("Checking the collection…");
    const c = await checkCollection(conn, collection, me);
    if (!c.ok) throw new Error(c.reason);
  }
  const mintKp = Keypair.generate();
  const rent = await conn.getMinimumBalanceForRentExemption(MINT_BYTES);
  const sigs: string[] = [];
  onStep?.(p.kind === "collection" ? "Creating the collection…" : "Creating the NFT…");
  sigs.push(await sendInstructions(conn, wallet, nftInstructions(me, mintKp.publicKey, rent, p), [mintKp], priority));
  let verified = false;
  if (collection) {
    onStep?.("Adding it to the collection…");
    sigs.push(await sendInstructions(conn, wallet, [verifySizedCollectionItem({ mint: mintKp.publicKey, collectionAuthority: me, payer: me, collectionMint: collection })], [], priority));
    verified = true;
  }
  return { mint: mintKp.publicKey.toBase58(), metadata: metadataAddress(mintKp.publicKey).toBase58(), account: ataAddress(me, mintKp.publicKey).toBase58(), signatures: sigs, verified };
}
