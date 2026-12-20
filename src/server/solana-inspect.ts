import { base58Decode, base58Encode } from "./base58";
import { SolanaRpcError, rpc, type Cluster } from "./helius";

/* Lookups behind the Solana Inspect tab. Everything returned is public chain data. */

export const isAddress = (a: unknown): a is string => typeof a === "string" && a.length >= 32 && a.length <= 44 && base58Decode(a)?.length === 32;
export const isSignature = (a: unknown): a is string => typeof a === "string" && a.length >= 64 && a.length <= 90 && base58Decode(a)?.length === 64;

const MAX_DATA_BYTES = 64 * 1024;

interface RawAccount {
  lamports: number;
  owner: string;
  executable: boolean;
  rentEpoch?: number | string;
  space?: number;
  data: [string, string] | { program: string; parsed: { type?: string; info?: Record<string, unknown> }; space?: number };
}

export interface AccountLookup {
  cluster: Cluster;
  address: string;
  exists: boolean;
  lamports: number;
  owner: string | null;
  executable: boolean;
  rentEpoch: string | null;
  space: number;
  /** The smallest balance that keeps an account of this size rent-exempt. */
  rentExemptMin: number | null;
  /** Set when the node understood the account (token accounts, mints, stake, vote, loaders…). */
  parsed: { program: string; type: string | null; info: Record<string, unknown> } | null;
  /** Raw account data, base64, for everything the node didn't parse. */
  dataBase64: string | null;
  truncated: boolean;
}

/** Large byte arrays inside parsed data (a program's code) aren't useful here: replace them with a note. */
function trimBig(info: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(info)) {
    if (Array.isArray(v) && typeof v[0] === "string" && v[1] === "base64" && v[0].length > 2048) out[k] = `(${Math.floor((v[0].length * 3) / 4).toLocaleString()} bytes of data not shown)`;
    else out[k] = v;
  }
  return out;
}

export async function lookupAccount(cluster: Cluster, address: string): Promise<AccountLookup> {
  const { result } = await rpc<{ value: RawAccount | null }>(cluster, "getAccountInfo", [address, { encoding: "jsonParsed", commitment: "confirmed" }]);
  const base = { cluster, address };
  const acct = result?.value;
  if (!acct) return { ...base, exists: false, lamports: 0, owner: null, executable: false, rentEpoch: null, space: 0, rentExemptMin: null, parsed: null, dataBase64: null, truncated: false };

  let space = acct.space ?? 0;
  let parsed: AccountLookup["parsed"] = null;
  let dataBase64: string | null = null;
  let truncated = false;
  if (Array.isArray(acct.data)) {
    const b64 = acct.data[0] ?? "";
    space = space || Math.floor((b64.length * 3) / 4);
    if (b64.length > Math.ceil((MAX_DATA_BYTES * 4) / 3)) {
      dataBase64 = b64.slice(0, Math.ceil((MAX_DATA_BYTES * 4) / 3) - (Math.ceil((MAX_DATA_BYTES * 4) / 3) % 4));
      truncated = true;
    } else dataBase64 = b64;
  } else if (acct.data && typeof acct.data === "object") {
    parsed = { program: acct.data.program, type: acct.data.parsed?.type ?? null, info: trimBig(acct.data.parsed?.info ?? {}) };
    space = acct.data.space ?? space;
  }

  let rentExemptMin: number | null = null;
  try {
    rentExemptMin = (await rpc<number>(cluster, "getMinimumBalanceForRentExemption", [space])).result;
  } catch {
    /* a nice-to-have */
  }
  return { ...base, exists: true, lamports: acct.lamports, owner: acct.owner, executable: !!acct.executable, rentEpoch: acct.rentEpoch != null ? String(acct.rentEpoch) : null, space, rentExemptMin, parsed, dataBase64, truncated };
}

const MAX_LOG_LINES = 600;

export async function lookupTransaction(cluster: Cluster, signature: string): Promise<{ cluster: Cluster; signature: string; tx: unknown }> {
  const { result } = await rpc<{ meta?: { logMessages?: string[] | null } & Record<string, unknown> } & Record<string, unknown>>(
    cluster,
    "getTransaction",
    [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }],
    12000,
  );
  if (!result) throw new SolanaRpcError(404, `That transaction wasn't found on ${cluster}. Check the signature and the network. (Nodes only keep recent history, and it must be confirmed.)`);
  const logs = result.meta?.logMessages;
  if (result.meta && Array.isArray(logs) && logs.length > MAX_LOG_LINES) {
    result.meta.logMessages = [...logs.slice(0, MAX_LOG_LINES), `… ${logs.length - MAX_LOG_LINES} more log lines not shown`];
  }
  return { cluster, signature, tx: result };
}

export interface ProgramAccountsResult {
  cluster: Cluster;
  programId: string;
  /** How many accounts of this type exist. */
  total: number;
  accounts: { pubkey: string; lamports: number; dataBase64: string }[];
}

/**
 * Accounts of one Anchor type: those owned by the program whose first 8 bytes are the type's discriminator.
 * It asks first for the addresses only (cheap) and then fetches the data of just the first `limit`.
 */
export async function lookupProgramAccounts(cluster: Cluster, programId: string, discriminatorHex: string, limit: number): Promise<ProgramAccountsResult> {
  const disc = Uint8Array.from(discriminatorHex.match(/../g)!.map((h) => parseInt(h, 16)));
  const { result: keys } = await rpc<{ pubkey: string }[]>(
    cluster,
    "getProgramAccounts",
    [programId, { encoding: "base64", dataSlice: { offset: 0, length: 0 }, filters: [{ memcmp: { offset: 0, bytes: base58Encode(disc) } }] }],
    20000,
  );
  const list = Array.isArray(keys) ? keys : [];
  const first = list.slice(0, limit).map((k) => k.pubkey);
  const accounts: ProgramAccountsResult["accounts"] = [];
  for (let i = 0; i < first.length; i += 100) {
    const chunk = first.slice(i, i + 100);
    const { result } = await rpc<{ value: ({ lamports: number; data: [string, string] } | null)[] }>(cluster, "getMultipleAccounts", [chunk, { encoding: "base64", commitment: "confirmed" }]);
    (result?.value ?? []).forEach((a, j) => {
      if (a) accounts.push({ pubkey: chunk[j], lamports: a.lamports, dataBase64: a.data[0] });
    });
  }
  return { cluster, programId, total: list.length, accounts };
}
