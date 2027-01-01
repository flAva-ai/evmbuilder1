import { Connection, Keypair, PublicKey, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { withPriorityFee } from "./priority";
import {
  BUFFER_HEADER_BYTES,
  LOADER_V3,
  PROGRAMDATA_HEADER_BYTES,
  WRITE_CHUNK_BYTES,
  closeBufferInstruction,
  createBufferInstructions,
  deployInstructions,
  extendProgramInstruction,
  parseBufferHeader,
  parseProgramAccount,
  parseProgramDataHeader,
  programDataAddress,
  upgradeInstructions,
  writeInstruction,
  PROGRAM_ACCOUNT_BYTES,
} from "./loader-v3";

export type DeployCluster = "devnet" | "testnet";

export interface WalletSigner {
  publicKey: PublicKey;
  /** Signs every transaction (adds the wallet's signature, keeps others). */
  signAll(txs: Transaction[]): Promise<Transaction[]>;
}

export type DeployEvent =
  | { type: "step"; id: string; label: string; status: "active" | "done" | "error"; detail?: string; signature?: string }
  | { type: "progress"; done: number; total: number };

export interface DeployResult {
  mode: "deploy" | "upgrade";
  programId: string;
  programData: string;
  buffer: string;
  signatures: string[];
}

export class DeployError extends Error {
  constructor(
    message: string,
    /** Buffer left on chain (so it can be resumed or closed), if one was created. */
    public buffer?: string,
  ) {
    super(message);
  }
}

export const ELF_MAGIC = [0x7f, 0x45, 0x4c, 0x46];

export function validateProgramBinary(bytes: Uint8Array): string | null {
  if (bytes.length < 1024) return "That file is too small to be a compiled Solana program.";
  if (bytes.length > 10 * 1024 * 1024) return "Programs can be at most 10 MiB.";
  if (!ELF_MAGIC.every((b, i) => bytes[i] === b)) return "That isn't a compiled program (.so). Run `anchor build` and use target/deploy/<name>.so.";
  return null;
}

/** Reads a Solana CLI keypair file: a JSON array of 64 bytes. */
export function parseKeypairJson(text: string): Keypair {
  let arr: unknown;
  try {
    arr = JSON.parse(text);
  } catch {
    throw new Error("That isn't a keypair file (expected a JSON array of 64 numbers).");
  }
  if (!Array.isArray(arr) || arr.length !== 64 || arr.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    throw new Error("That isn't a keypair file (expected a JSON array of 64 numbers).");
  }
  try {
    return Keypair.fromSecretKey(Uint8Array.from(arr as number[]));
  } catch {
    throw new Error("That keypair file is corrupt: its public half doesn't match its secret half.");
  }
}

/** A web3.js Connection that sends every call through our server's RPC proxy (the RPC key stays on the server). */
export function proxyConnection(cluster: DeployCluster, fetchImpl: typeof fetch = fetch): Connection {
  const one = async (req: { id: number; method: string; params?: unknown[] }) => {
    const res = await fetchImpl("/api/solana/rpc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cluster, method: req.method, params: req.params ?? [] }),
      cache: "no-store",
    });
    const json = (await res.json().catch(() => null)) as { result?: unknown; error?: string } | null;
    return res.ok && json && "result" in json
      ? { jsonrpc: "2.0", id: req.id, result: json.result }
      : { jsonrpc: "2.0", id: req.id, error: { code: -32000, message: json?.error ?? `The server answered ${res.status}.` } };
  };
  const adapter = (async (_url: unknown, init?: { body?: unknown }) => {
    const body = JSON.parse(String(init?.body ?? "null"));
    const out = Array.isArray(body) ? await Promise.all(body.map(one)) : await one(body);
    return new Response(JSON.stringify(out), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return new Connection("http://flava.invalid", { commitment: "confirmed", fetch: adapter, disableRetryOnRateLimit: true });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const CONFIRM_TIMEOUT_MS = 60_000;

interface Ctx {
  conn: Connection;
  wallet: WalletSigner;
  emit: (e: DeployEvent) => void;
  signal?: AbortSignal;
  /** Priority fee in micro-lamports per compute unit (0 or unset: none). */
  priority?: number;
}

function checkAbort(ctx: Ctx) {
  if (ctx.signal?.aborted) throw new Error("Cancelled.");
}

/** Signs (local signers first, then the wallet) and sends one transaction; resolves once it is confirmed. */
export interface SolSimulation {
  ok: boolean;
  /** Plain-English reason when the transaction would fail. */
  reason?: string;
  logs: string[];
  unitsConsumed?: number;
  /** Network base fee in lamports (priority fees not included). */
  feeLamports: number;
}

const BASE_FEE_LAMPORTS = 5000;

/** Turns a failed simulation into one readable sentence. */
export function explainSimulationFailure(err: unknown, logs: string[]): string {
  const text = JSON.stringify(err);
  if (/InsufficientFundsForRent|InsufficientFunds|"Custom":1\b/.test(text) && /insufficient|InsufficientFunds/i.test(text + logs.join(" "))) return "The wallet doesn't have enough SOL for this transaction.";
  if (/AccountNotFound/.test(text)) return "The wallet account doesn't exist on this network yet. It needs some SOL first (on devnet, use a faucet).";
  if (/BlockhashNotFound/.test(text)) return "The network didn't recognise the recent blockhash. Try again.";
  const logLine = [...logs].reverse().find((l) => /Error|failed|insufficient|custom program error/i.test(l));
  const clean = logLine?.replace(/^Program log: /, "").replace(/^Program \w+ /, "");
  return `The network says this would fail${clean ? `: ${clean}` : ""}${err ? ` (${text})` : ""}.`;
}

/** Runs the transaction against the cluster without signing or sending it. Returns null when the RPC can't simulate. */
export async function simulateInstructions(conn: Connection, payer: PublicKey, ixs: TransactionInstruction[]): Promise<SolSimulation | null> {
  try {
    const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: payer, blockhash, lastValidBlockHeight }).add(...ixs);
    const res = await conn.simulateTransaction(tx);
    const v = res?.value;
    if (!v) return null;
    const logs = v.logs ?? [];
    return {
      ok: !v.err,
      ...(v.err ? { reason: explainSimulationFailure(v.err, logs) } : {}),
      logs,
      ...(typeof v.unitsConsumed === "number" ? { unitsConsumed: v.unitsConsumed } : {}),
      feeLamports: BASE_FEE_LAMPORTS,
    };
  } catch {
    return null;
  }
}

async function sendAndConfirm(ctx: Ctx, rawIxs: TransactionInstruction[], localSigners: Keypair[]): Promise<string> {
  const ixs = withPriorityFee(rawIxs, ctx.priority);
  // Pre-flight: a transaction that is going to fail is stopped before the wallet is asked to sign it.
  const pre = await simulateInstructions(ctx.conn, ctx.wallet.publicKey, ixs);
  if (pre && !pre.ok) throw new Error(pre.reason ?? "The network says this transaction would fail.");
  for (let attempt = 0; attempt < 3; attempt++) {
    checkAbort(ctx);
    const { blockhash, lastValidBlockHeight } = await ctx.conn.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: ctx.wallet.publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
    if (localSigners.length) tx.partialSign(...localSigners);
    const [signed] = await ctx.wallet.signAll([tx]);
    const sig = await ctx.conn.sendRawTransaction(signed.serialize(), { skipPreflight: false, maxRetries: 3 });
    const res = await waitFor(ctx, [sig], lastValidBlockHeight);
    if (res.get(sig) === "ok") return sig;
    if (res.get(sig) === "failed") throw new Error(await describeFailure(ctx.conn, sig));
    // expired: try again with a fresh blockhash
  }
  throw new Error("The transaction didn't confirm after 3 tries.");
}

async function describeFailure(conn: Connection, sig: string): Promise<string> {
  const st = await conn.getSignatureStatuses([sig], { searchTransactionHistory: true });
  const err = st.value[0]?.err;
  return `The network rejected a transaction${err ? `: ${JSON.stringify(err)}` : ""}.`;
}

type Outcome = "ok" | "failed" | "expired";

/** Polls until every signature is confirmed, failed, or its blockhash has expired. */
async function waitFor(ctx: Ctx, sigs: string[], lastValidBlockHeight: number): Promise<Map<string, Outcome | undefined>> {
  const out = new Map<string, Outcome | undefined>();
  const started = Date.now();
  for (;;) {
    checkAbort(ctx);
    const pending = sigs.filter((s) => !out.has(s));
    if (!pending.length) return out;
    for (let i = 0; i < pending.length; i += 200) {
      const slice = pending.slice(i, i + 200);
      const st = await ctx.conn.getSignatureStatuses(slice);
      st.value.forEach((v, j) => {
        if (!v) return;
        if (v.err) out.set(slice[j], "failed");
        else if (v.confirmationStatus === "confirmed" || v.confirmationStatus === "finalized") out.set(slice[j], "ok");
      });
    }
    if (sigs.every((s) => out.has(s))) return out;
    const height = await ctx.conn.getBlockHeight("confirmed").catch(() => 0);
    if ((height && height > lastValidBlockHeight) || Date.now() - started > CONFIRM_TIMEOUT_MS) {
      for (const s of sigs) if (!out.has(s)) out.set(s, "expired");
      return out;
    }
    await sleep(1500);
  }
}

/** Sends the given Write chunks in batches; retries any that expire. Returns signatures. */
async function writeChunks(ctx: Ctx, buffer: PublicKey, bytes: Uint8Array, indices: number[], doneAlready: number, total: number): Promise<string[]> {
  const BATCH = 48;
  const all: string[] = [];
  let remaining = [...indices];
  let done = doneAlready;
  let rounds = 0;
  while (remaining.length) {
    if (++rounds > 6) throw new Error("Writing the program kept failing. Check the network and try again; progress is kept.");
    const next: number[] = [];
    for (let i = 0; i < remaining.length; i += BATCH) {
      const group = remaining.slice(i, i + BATCH);
      const { blockhash, lastValidBlockHeight } = await ctx.conn.getLatestBlockhash("confirmed");
      const txs = group.map((idx) => {
        const offset = idx * WRITE_CHUNK_BYTES;
        const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + WRITE_CHUNK_BYTES));
        return new Transaction({ feePayer: ctx.wallet.publicKey, blockhash, lastValidBlockHeight }).add(...withPriorityFee([writeInstruction(buffer, ctx.wallet.publicKey, offset, chunk)], ctx.priority));
      });
      const signed = await ctx.wallet.signAll(txs);
      const sigs: string[] = [];
      let cursor = 0;
      const workers = Array.from({ length: 8 }, async () => {
        while (cursor < signed.length) {
          const mine = cursor++;
          checkAbort(ctx);
          sigs[mine] = await ctx.conn.sendRawTransaction(signed[mine].serialize(), { skipPreflight: true, maxRetries: 3 });
        }
      });
      await Promise.all(workers);
      const res = await waitFor(ctx, sigs, lastValidBlockHeight);
      sigs.forEach((sig, j) => {
        const r = res.get(sig);
        if (r === "ok") {
          done++;
          all.push(sig);
        } else if (r === "failed") throw new Error(`A write transaction was rejected (${sig.slice(0, 8)}…).`);
        else next.push(group[j]);
      });
      ctx.emit({ type: "progress", done, total });
    }
    remaining = next;
  }
  return all;
}

async function readAccount(conn: Connection, address: PublicKey) {
  return conn.getAccountInfo(address, "confirmed");
}

/** Which chunk indices of the buffer don't (yet) hold the right bytes. */
function differingChunks(onChain: Uint8Array | null, bytes: Uint8Array): number[] {
  const n = Math.ceil(bytes.length / WRITE_CHUNK_BYTES);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = i * WRITE_CHUNK_BYTES;
    const e = Math.min(bytes.length, s + WRITE_CHUNK_BYTES);
    let same = onChain !== null && onChain.length >= BUFFER_HEADER_BYTES + e;
    for (let j = s; same && j < e; j++) if (onChain![BUFFER_HEADER_BYTES + j] !== bytes[j]) same = false;
    if (!same) out.push(i);
  }
  return out;
}

export interface DeployOptions {
  cluster: DeployCluster;
  conn: Connection;
  wallet: WalletSigner;
  program: Uint8Array;
  /** Needed to create a new program; an upgrade only needs its public key. */
  programKeypair: Keypair | null;
  programId: PublicKey;
  /** Bytes reserved for future upgrades (>= program length). */
  maxDataLen: number;
  /** Continue with a buffer left by an interrupted deploy. */
  resumeBuffer?: PublicKey;
  emit: (e: DeployEvent) => void;
  signal?: AbortSignal;
  /** Priority fee in micro-lamports per compute unit. Unset or 0 sends no priority fee. */
  priorityMicroLamports?: number;
}

export async function deployProgram(o: DeployOptions): Promise<DeployResult> {
  const ctx: Ctx = { conn: o.conn, wallet: o.wallet, emit: o.emit, signal: o.signal, priority: o.priorityMicroLamports };
  const { emit } = ctx;
  const payer = o.wallet.publicKey;
  const len = o.program.length;
  const sigs: string[] = [];
  const programData = programDataAddress(o.programId);
  let buffer: PublicKey | undefined;

  const step = (id: string, label: string, status: "active" | "done" | "error", extra: { detail?: string; signature?: string } = {}) =>
    emit({ type: "step", id, label, status, ...extra });

  try {
    /* 0. what's on chain now */
    step("inspect", "Checking the network", "active");
    const existing = await readAccount(o.conn, o.programId);
    let mode: "deploy" | "upgrade" = "deploy";
    let capacity = 0;
    if (existing) {
      if (!existing.owner.equals(LOADER_V3)) throw new DeployError("That program ID already belongs to something that isn't a program. Pick a different program ID.");
      const pa = parseProgramAccount(existing.data);
      if (!pa || !pa.programData.equals(programData)) throw new DeployError("That program ID is taken by an account Flava can't upgrade.");
      const pd = await readAccount(o.conn, programData);
      const hdr = pd ? parseProgramDataHeader(pd.data) : null;
      if (!pd || !hdr) throw new DeployError("The program exists but its data account can't be read (it may be closed).");
      if (!hdr.authority) throw new DeployError("This program is immutable (its upgrade authority was removed), so it can't be upgraded.");
      if (!hdr.authority.equals(payer)) throw new DeployError(`Only ${hdr.authority.toBase58()} can upgrade this program. Connect that wallet.`);
      mode = "upgrade";
      capacity = pd.data.length - PROGRAMDATA_HEADER_BYTES;
    } else if (!o.programKeypair) {
      throw new DeployError("A first deploy needs the program's keypair file.");
    }
    if (mode === "deploy" && o.maxDataLen < len) throw new DeployError("Reserved size can't be smaller than the program.");
    step("inspect", mode === "upgrade" ? "Program exists on this network: this will be an upgrade" : "New program: this will be a first deploy", "done");

    /* 1. buffer */
    const total = Math.ceil(len / WRITE_CHUNK_BYTES);
    let missing: number[] = Array.from({ length: total }, (_, i) => i);
    if (o.resumeBuffer) {
      buffer = o.resumeBuffer;
      step("buffer", "Reading the interrupted upload", "active");
      const acct = await readAccount(o.conn, buffer);
      const hdr = acct && acct.owner.equals(LOADER_V3) ? parseBufferHeader(acct.data) : null;
      if (!acct || !hdr || !hdr.authority?.equals(payer) || acct.data.length !== BUFFER_HEADER_BYTES + len) {
        throw new DeployError("That buffer can't be resumed (missing, a different size, or owned by another wallet).", buffer.toBase58());
      }
      missing = differingChunks(acct.data, o.program);
      step("buffer", `Resuming: ${total - missing.length} of ${total} pieces are already uploaded`, "done");
    } else {
      step("buffer", "Creating the upload buffer", "active");
      const bufferKp = Keypair.generate();
      buffer = bufferKp.publicKey;
      const rent = await o.conn.getMinimumBalanceForRentExemption(BUFFER_HEADER_BYTES + len);
      const sig = await sendAndConfirm(ctx, createBufferInstructions(payer, buffer, payer, rent, len), [bufferKp]);
      sigs.push(sig);
      step("buffer", `Created buffer ${buffer.toBase58().slice(0, 8)}…`, "done", { signature: sig });
    }

    /* 2. write + verify (verification doubles as repair) */
    step("write", `Uploading ${len.toLocaleString()} bytes in ${missing.length} transactions`, "active");
    emit({ type: "progress", done: total - missing.length, total });
    if (missing.length) sigs.push(...(await writeChunks(ctx, buffer, o.program, missing, total - missing.length, total)));
    for (let round = 0; ; round++) {
      const acct = await readAccount(o.conn, buffer);
      const bad = differingChunks(acct ? acct.data : null, o.program);
      if (bad.length === 0) break;
      if (round >= 2) throw new DeployError("The uploaded program doesn't match your file after retrying.", buffer.toBase58());
      sigs.push(...(await writeChunks(ctx, buffer, o.program, bad, total - bad.length, total)));
    }
    step("write", "Upload verified byte for byte", "done");

    /* 3. deploy or upgrade */
    if (mode === "deploy") {
      step("deploy", "Deploying the program", "active");
      const programRent = await o.conn.getMinimumBalanceForRentExemption(PROGRAM_ACCOUNT_BYTES);
      const sig = await sendAndConfirm(ctx, deployInstructions(payer, o.programId, buffer, payer, programRent, o.maxDataLen), [o.programKeypair!]);
      sigs.push(sig);
      step("deploy", "Program deployed", "done", { signature: sig });
    } else {
      if (len > capacity) {
        step("extend", `Making room: the program grows by ${(len - capacity).toLocaleString()} bytes`, "active");
        let need = len - capacity;
        while (need > 0) {
          const add = Math.min(need, 10_240);
          const sig = await sendAndConfirm(ctx, [extendProgramInstruction(o.programId, payer, add)], []);
          sigs.push(sig);
          need -= add;
        }
        step("extend", "Program data account extended", "done");
      }
      step("deploy", "Upgrading the program", "active");
      const sig = await sendAndConfirm(ctx, upgradeInstructions(o.programId, buffer, payer, payer), []);
      sigs.push(sig);
      step("deploy", "Program upgraded", "done", { signature: sig });
    }

    /* 4. confirm the result */
    step("verify", "Checking the deployed program", "active");
    const prog = await readAccount(o.conn, o.programId);
    if (!prog || !prog.executable || !prog.owner.equals(LOADER_V3)) throw new DeployError("The transaction went through but the program account doesn't look deployed.", buffer.toBase58());
    step("verify", "Program is live", "done");
    return { mode, programId: o.programId.toBase58(), programData: programData.toBase58(), buffer: buffer.toBase58(), signatures: sigs };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    emit({ type: "step", id: "error", label: msg, status: "error" });
    if (e instanceof DeployError) throw e;
    throw new DeployError(msg, buffer?.toBase58());
  }
}

/** Closes a leftover buffer and returns its lamports to the wallet. */
export async function reclaimBuffer(conn: Connection, wallet: WalletSigner, buffer: PublicKey): Promise<string> {
  const ctx: Ctx = { conn, wallet, emit: () => {} };
  return sendAndConfirm(ctx, [closeBufferInstruction(buffer, wallet.publicKey, wallet.publicKey)], []);
}

export function explorerTx(sig: string, cluster: DeployCluster): string {
  return `https://explorer.solana.com/tx/${sig}?cluster=${cluster}`;
}
export function explorerAddress(addr: string, cluster: DeployCluster): string {
  return `https://explorer.solana.com/address/${addr}?cluster=${cluster}`;
}

/** Sends one transaction made of `ixs`, signed by the wallet, and waits for it to confirm. */
export async function sendInstructions(conn: Connection, wallet: WalletSigner, ixs: TransactionInstruction[], localSigners: Keypair[] = [], priorityMicroLamports?: number): Promise<string> {
  return sendAndConfirm({ conn, wallet, emit: () => {}, priority: priorityMicroLamports }, ixs, localSigners);
}
