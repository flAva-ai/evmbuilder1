"use client";

import { useState } from "react";
import { Wallet } from "lucide-react";
import { connectSolana, detectSolanaWallet, type DetectedSolanaWallet } from "@/lib/solana-wallet";
import { primaryBtn } from "../tools/parts";

export type SolWallet = { w: DetectedSolanaWallet; address: string };

/** Connects a browser Solana wallet. `bar` is the "connect" prompt or the connected address. */
export function useSolWallet(prefix: string, prompt: string) {
  const [wallet, setWallet] = useState<SolWallet | null>(null);
  const [error, setError] = useState("");

  async function connect() {
    setError("");
    const w = detectSolanaWallet();
    if (!w) return setError("No Solana wallet found. Install Phantom, Solflare or Backpack and reload.");
    try {
      setWallet({ w, address: await connectSolana(w) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The wallet didn't connect.");
    }
  }

  const bar = !wallet ? (
    <div className="flex items-center gap-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 py-3">
      <Wallet size={15} className="text-[var(--text-tertiary)] shrink-0" />
      <p className="text-[12px] text-[var(--text-secondary)] flex-1">{prompt}</p>
      <button className={primaryBtn} onClick={() => void connect()} data-testid={`${prefix}-connect`}>Connect</button>
    </div>
  ) : (
    <p className="text-[11px] font-mono text-[var(--text-tertiary)] break-all" data-testid={`${prefix}-address`}>Connected: {wallet.address}</p>
  );
  return { wallet, bar, connectError: error };
}
