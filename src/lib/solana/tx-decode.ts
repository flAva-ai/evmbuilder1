import { base58Decode } from "@/server/base58";
import { ANCHOR_ERRORS, DecodeError, base64ToBytes, decodeEventData, decodeInstructionData, describeErrorCode, type Decoded, type LooseIdl } from "./idl-decode";

/* Turns a transaction fetched with jsonParsed encoding into something readable: who signed, what each
 * instruction did (named from an IDL when it's an Anchor program), what moved, the logs, and why it failed. */

export const KNOWN_PROGRAMS: Record<string, string> = {
  "11111111111111111111111111111111": "System Program",
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: "Token Program",
  TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: "Token-2022 Program",
  ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: "Associated Token Account Program",
  ComputeBudget111111111111111111111111111111: "Compute Budget Program",
  MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr: "Memo Program",
  Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo: "Memo Program (v1)",
  BPFLoaderUpgradeab1e11111111111111111111111: "BPF Upgradeable Loader",
  Stake11111111111111111111111111111111111111: "Stake Program",
  Vote111111111111111111111111111111111111111: "Vote Program",
  AddressLookupTab1e1111111111111111111111111: "Address Lookup Table Program",
  metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s: "Metaplex Token Metadata",
  So11111111111111111111111111111111111111112: "Wrapped SOL",
};

export interface IdlSource {
  idl: LooseIdl;
  /** A label for where it came from, such as "your program". */
  label: string;
}

export interface TxAccountRef {
  pubkey: string;
  name?: string;
  signer?: boolean;
  writable?: boolean;
}

export interface DecodedSolIx {
  /** "2" for the third instruction, "2.1" for its second inner call. */
  index: string;
  programId: string;
  programName: string;
  kind: "parsed" | "idl" | "raw";
  title: string;
  /** Where the names came from, for `kind: "idl"`. */
  source?: string;
  args: { name: string; value: Decoded }[];
  accounts: TxAccountRef[];
  dataHex?: string;
  inner: DecodedSolIx[];
}

export interface LogLine {
  depth: number;
  kind: "invoke" | "success" | "fail" | "log" | "data" | "consumed" | "other";
  text: string;
}

export interface DecodedSolTx {
  signature: string;
  slot: number | null;
  blockTime: number | null;
  version: string;
  status: "success" | "failed";
  error: { text: string; instruction?: number; code?: number; name?: string; msg?: string; source?: string } | null;
  feeLamports: number;
  computeUnits: number | null;
  signers: string[];
  instructions: DecodedSolIx[];
  solChanges: { account: string; before: number; after: number; change: number }[];
  tokenChanges: { account: string; owner: string | null; mint: string; change: string; decimals: number }[];
  logs: LogLine[];
  events: { name: string; value: Decoded; source: string }[];
}

/* ---- the slice of the RPC response we read (jsonParsed encoding) ---- */
interface RawKey {
  pubkey: string;
  signer?: boolean;
  writable?: boolean;
}
interface RawIx {
  programId: string;
  program?: string;
  parsed?: { type?: string; info?: Record<string, unknown> } | string;
  accounts?: string[];
  data?: string;
}
interface RawTokenBal {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string; decimals: number };
}
export interface RawTx {
  slot?: number;
  blockTime?: number | null;
  version?: number | string;
  meta?: {
    err?: unknown;
    fee?: number;
    computeUnitsConsumed?: number;
    logMessages?: string[] | null;
    preBalances?: number[];
    postBalances?: number[];
    preTokenBalances?: RawTokenBal[] | null;
    postTokenBalances?: RawTokenBal[] | null;
    innerInstructions?: { index: number; instructions: RawIx[] }[] | null;
  } | null;
  transaction?: {
    signatures?: string[];
    message?: { accountKeys?: RawKey[]; instructions?: RawIx[] };
  };
}

const progName = (id: string, idls: IdlSource[]) => KNOWN_PROGRAMS[id] ?? idls.find((s) => s.idl.address === id)?.idl.metadata?.name ?? "Unknown program";

function bytesOf(data: string | undefined): Uint8Array | null {
  if (!data) return new Uint8Array(0);
  return base58Decode(data);
}

function decodeIx(raw: RawIx, index: string, keys: Map<string, RawKey>, idls: IdlSource[]): DecodedSolIx {
  const accountsOf = (list: string[] | undefined, names?: string[]): TxAccountRef[] =>
    (list ?? []).map((pk, i) => ({ pubkey: pk, name: names?.[i], signer: keys.get(pk)?.signer, writable: keys.get(pk)?.writable }));
  const base = { index, programId: raw.programId, programName: progName(raw.programId, idls), inner: [] as DecodedSolIx[] };

  // The node already understood this one (System, Token, Memo, …).
  if (raw.parsed && typeof raw.parsed === "object") {
    const info = raw.parsed.info ?? {};
    const args = Object.entries(info).map(([name, value]) => ({ name, value: value as Decoded }));
    const accts = Object.entries(info)
      .filter(([, v]) => typeof v === "string" && keys.has(v as string))
      .map(([k, v]) => ({ pubkey: v as string, name: k, signer: keys.get(v as string)?.signer, writable: keys.get(v as string)?.writable }));
    return { ...base, kind: "parsed", title: `${raw.program ?? base.programName}: ${raw.parsed.type ?? "instruction"}`, args: args.filter((a) => !accts.some((c) => c.name === a.name)), accounts: accts };
  }

  const data = bytesOf(raw.data);
  const dataHex = data ? Array.from(data, (b) => b.toString(16).padStart(2, "0")).join("") : undefined;
  if (data && data.length >= 8) {
    // Prefer an IDL for this program's address; otherwise any IDL that has a matching discriminator.
    const ordered = [...idls.filter((s) => s.idl.address === raw.programId), ...idls.filter((s) => s.idl.address !== raw.programId)];
    for (const src of ordered) {
      try {
        const d = decodeInstructionData(src.idl, data);
        if (d) {
          if (src.idl.address && src.idl.address !== raw.programId && ordered.some((o) => o.idl.address === raw.programId)) continue;
          return { ...base, kind: "idl", source: src.label, title: `${src.idl.metadata?.name ?? "program"}::${d.name}`, args: d.args, accounts: accountsOf(raw.accounts, d.accountNames), dataHex };
        }
      } catch (e) {
        if (!(e instanceof DecodeError)) throw e;
        return { ...base, kind: "raw", title: `${d_name(src, data)} (couldn't read arguments: ${e.message})`, args: [], accounts: accountsOf(raw.accounts), dataHex };
      }
    }
  }
  return { ...base, kind: "raw", title: base.programName === "Unknown program" ? "Unrecognised instruction" : `${base.programName}: instruction`, args: [], accounts: accountsOf(raw.accounts), dataHex };
}

const d_name = (src: IdlSource, data: Uint8Array) => src.idl.instructions.find((i) => i.discriminator && i.discriminator.every((b, k) => data[k] === b))?.name ?? "instruction";

/** "InstructionError": [2, {"Custom": 6001}] and friends, as words. */
function describeError(err: unknown, idls: IdlSource[], programAt: (ix: number) => string | undefined): DecodedSolTx["error"] {
  if (err == null) return null;
  if (typeof err === "string") return { text: friendlyTxError(err) };
  const e = err as Record<string, unknown>;
  const ie = e.InstructionError;
  if (Array.isArray(ie) && ie.length === 2) {
    const [idx, what] = ie as [number, unknown];
    const where = `Instruction ${idx + 1}`;
    if (what && typeof what === "object" && "Custom" in (what as object)) {
      const code = Number((what as { Custom: number }).Custom);
      const prog = programAt(idx);
      const pool = idls.filter((s) => !s.idl.address || s.idl.address === prog);
      for (const src of pool.length ? pool : idls) {
        const d = describeErrorCode(code, src.idl);
        if (d?.source === "program") return { text: `${where} failed with ${d.name} (${code})${d.msg ? `: ${d.msg}` : ""}`, instruction: idx, code, name: d.name, msg: d.msg, source: "program" };
      }
      const a = ANCHOR_ERRORS[code];
      if (a) return { text: `${where} failed with ${a[0]} (${code}): ${a[1]}`, instruction: idx, code, name: a[0], msg: a[1], source: "anchor" };
      return { text: `${where} failed with custom program error ${code} (0x${code.toString(16)}). Add the program's IDL to see its name.`, instruction: idx, code };
    }
    return { text: `${where} failed: ${typeof what === "string" ? friendlyTxError(what) : JSON.stringify(what)}`, instruction: idx };
  }
  return { text: JSON.stringify(err) };
}

const TX_ERRORS: Record<string, string> = {
  BlockhashNotFound: "The blockhash had expired before the transaction landed",
  InsufficientFundsForFee: "The fee payer can't afford the fee",
  InsufficientFundsForRent: "An account would have been left below the rent-exempt minimum",
  AccountNotFound: "An account in the transaction doesn't exist",
  AlreadyProcessed: "This transaction was already processed",
  InvalidAccountData: "An account holds data the program can't use",
  InvalidInstructionData: "The instruction data is invalid",
  MissingRequiredSignature: "A required signature is missing",
  AccountAlreadyInitialized: "The account is already initialised",
  UninitializedAccount: "The account isn't initialised",
  InsufficientFunds: "An account doesn't have enough lamports",
  ComputationalBudgetExceeded: "The transaction ran out of compute units",
  IncorrectProgramId: "An instruction was sent to the wrong program",
  ProgramFailedToComplete: "The program ran out of compute or hit a limit before it finished",
  ReadonlyDataModified: "A read-only account was modified",
  PrivilegeEscalation: "A program tried to use a privilege it wasn't given",
  AccountBorrowFailed: "An account was borrowed twice",
  ArithmeticOverflow: "An arithmetic operation overflowed",
};
const friendlyTxError = (s: string) => (TX_ERRORS[s] ? `${s}: ${TX_ERRORS[s]}` : s);

function parseLogs(lines: string[]): LogLine[] {
  const out: LogLine[] = [];
  let depth = 0;
  for (const text of lines) {
    let kind: LogLine["kind"] = "other";
    const inv = /^Program (\S+) invoke \[(\d+)\]/.exec(text);
    if (inv) {
      depth = Number(inv[2]);
      kind = "invoke";
    } else if (/^Program \S+ success$/.test(text)) kind = "success";
    else if (/^Program \S+ failed/.test(text)) kind = "fail";
    else if (text.startsWith("Program log:")) kind = "log";
    else if (text.startsWith("Program data:")) kind = "data";
    else if (/^Program \S+ consumed/.test(text)) kind = "consumed";
    out.push({ depth: kind === "invoke" ? depth - 1 : Math.max(0, depth - 1), kind, text });
    if (kind === "success" || kind === "fail") depth = Math.max(0, depth - 1);
  }
  return out;
}

export function decodeSolanaTx(raw: RawTx, signature: string, idls: IdlSource[]): DecodedSolTx {
  const keyList = raw.transaction?.message?.accountKeys ?? [];
  const keys = new Map(keyList.map((k) => [k.pubkey, k]));
  const meta = raw.meta ?? {};
  const top = raw.transaction?.message?.instructions ?? [];

  const instructions = top.map((ix, i) => decodeIx(ix, String(i), keys, idls));
  for (const group of meta.innerInstructions ?? []) {
    const parent = instructions[group.index];
    if (!parent) continue;
    parent.inner = group.instructions.map((ix, j) => decodeIx(ix, `${group.index}.${j + 1}`, keys, idls));
  }

  const logLines = meta.logMessages ?? [];
  const events: DecodedSolTx["events"] = [];
  for (const line of logLines) {
    const m = /^Program data: (\S+)/.exec(line);
    if (!m) continue;
    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(m[1]);
    } catch {
      continue;
    }
    for (const src of idls) {
      try {
        const ev = decodeEventData(src.idl, bytes);
        if (ev) {
          events.push({ ...ev, source: src.label });
          break;
        }
      } catch {
        /* not an event we can read */
      }
    }
  }

  const pre = meta.preBalances ?? [];
  const post = meta.postBalances ?? [];
  const solChanges = keyList
    .map((k, i) => ({ account: k.pubkey, before: pre[i] ?? 0, after: post[i] ?? 0, change: (post[i] ?? 0) - (pre[i] ?? 0) }))
    .filter((c) => c.change !== 0)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));

  const tokenChanges: DecodedSolTx["tokenChanges"] = [];
  const byIndex = new Map<number, { pre?: RawTokenBal; post?: RawTokenBal }>();
  for (const b of meta.preTokenBalances ?? []) byIndex.set(b.accountIndex, { ...(byIndex.get(b.accountIndex) ?? {}), pre: b });
  for (const b of meta.postTokenBalances ?? []) byIndex.set(b.accountIndex, { ...(byIndex.get(b.accountIndex) ?? {}), post: b });
  for (const [idx, { pre: p, post: q }] of byIndex) {
    const a = BigInt(p?.uiTokenAmount.amount ?? "0");
    const b = BigInt(q?.uiTokenAmount.amount ?? "0");
    if (a === b) continue;
    const decimals = (q ?? p)!.uiTokenAmount.decimals;
    const diff = b - a;
    const abs = diff < BigInt(0) ? -diff : diff;
    const s = abs.toString().padStart(decimals + 1, "0");
    const whole = s.slice(0, s.length - decimals);
    const frac = decimals ? s.slice(-decimals).replace(/0+$/, "") : "";
    tokenChanges.push({
      account: keyList[idx]?.pubkey ?? `account #${idx}`,
      owner: (q ?? p)?.owner ?? null,
      mint: (q ?? p)!.mint,
      change: `${diff < BigInt(0) ? "-" : "+"}${whole}${frac ? "." + frac : ""}`,
      decimals,
    });
  }

  const progAt = (ix: number) => top[ix]?.programId;
  return {
    signature: raw.transaction?.signatures?.[0] ?? signature,
    slot: raw.slot ?? null,
    blockTime: raw.blockTime ?? null,
    version: String(raw.version ?? "legacy"),
    status: meta.err == null ? "success" : "failed",
    error: describeError(meta.err, idls, progAt),
    feeLamports: meta.fee ?? 0,
    computeUnits: meta.computeUnitsConsumed ?? null,
    signers: keyList.filter((k) => k.signer).map((k) => k.pubkey),
    instructions,
    solChanges,
    tokenChanges,
    logs: parseLogs(logLines),
    events,
  };
}
