/**
 * Minimal Solana wallet access for sign-in. Works with any wallet that follows the Phantom-style
 * injected API (Phantom, Solflare, Backpack). No Solana libraries needed: sign-in only needs the public
 * key and one message signature.
 */
interface SolPublicKey {
  toString(): string;
}
export interface SolanaProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
  publicKey?: SolPublicKey | null;
  connect(): Promise<{ publicKey: SolPublicKey } | void>;
  signMessage(message: Uint8Array, display?: string): Promise<{ signature: Uint8Array } | Uint8Array>;
  /** Transaction signing (Phantom, Solflare, Backpack all provide these). */
  signTransaction?<T>(tx: T): Promise<T>;
  signAllTransactions?<T>(txs: T[]): Promise<T[]>;
}

interface WalletWindow {
  phantom?: { solana?: SolanaProvider };
  solflare?: SolanaProvider;
  backpack?: SolanaProvider;
  solana?: SolanaProvider;
}

export interface DetectedSolanaWallet {
  name: string;
  provider: SolanaProvider;
}

export function detectSolanaWallet(): DetectedSolanaWallet | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as WalletWindow;
  const candidates: [string, SolanaProvider | undefined][] = [
    ["Phantom", w.phantom?.solana ?? (w.solana?.isPhantom ? w.solana : undefined)],
    ["Solflare", w.solflare],
    ["Backpack", w.backpack],
    ["Solana wallet", w.solana],
  ];
  for (const [name, provider] of candidates) {
    if (provider && typeof provider.connect === "function" && typeof provider.signMessage === "function") return { name, provider };
  }
  return null;
}

export function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** Connects and returns the wallet's public key (base58). */
export async function connectSolana(w: DetectedSolanaWallet): Promise<string> {
  const res = await w.provider.connect();
  const key = (res && "publicKey" in res ? res.publicKey : w.provider.publicKey) ?? null;
  if (!key) throw new Error("The wallet didn't share an account.");
  return key.toString();
}

/** Signs a UTF-8 message and returns the 64-byte signature. */
export async function signSolanaMessage(w: DetectedSolanaWallet, message: string): Promise<Uint8Array> {
  const out = await w.provider.signMessage(new TextEncoder().encode(message), "utf8");
  const sig = out instanceof Uint8Array ? out : out.signature;
  if (!(sig instanceof Uint8Array) || sig.length !== 64) throw new Error("The wallet returned an unexpected signature.");
  return sig;
}

/** Signs transactions with the wallet: one prompt for the whole batch when the wallet supports it. */
export async function signTransactionsWithWallet<T>(w: DetectedSolanaWallet, txs: T[]): Promise<T[]> {
  const p = w.provider;
  if (typeof p.signAllTransactions === "function") return p.signAllTransactions(txs);
  if (typeof p.signTransaction === "function") {
    const out: T[] = [];
    for (const tx of txs) out.push(await p.signTransaction(tx));
    return out;
  }
  throw new Error("This wallet can't sign transactions.");
}
