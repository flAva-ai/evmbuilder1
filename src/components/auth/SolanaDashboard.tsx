"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useAuthStore, displayAddress } from "@/lib/auth-store";
import {
  fetchDeployCost,
  fetchOverview,
  fetchSolanaConfig,
  formatSol,
  type Cluster,
  type DeployCostResponse,
  type SolanaOverview,
} from "@/lib/solana-api";

type Keyed<T> = { key: string; data?: T; error?: string };

const card = "rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4";
const label = "text-[10.5px] font-medium uppercase tracking-wider text-[var(--text-tertiary)]";

function Row({ name, value, hint }: { name: string; value: string; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-[12.5px]">
      <span className="text-[var(--text-secondary)]">
        {name}
        {hint && <span className="block text-[10.5px] text-[var(--text-tertiary)]">{hint}</span>}
      </span>
      <span className="font-mono text-[var(--text-primary)] text-right">{value}</span>
    </div>
  );
}

interface Props {
  address: string;
  /** True when accounts are off: the address was connected or pasted, not signed in. */
  anonymous?: boolean;
  /** Anonymous mode: go back to pick another address. */
  onChangeAddress?: () => void;
}

export function SolanaDashboard({ address, anonymous = false, onChangeAddress }: Props) {
  const signOut = useAuthStore((s) => s.signOut);
  const chooseFamily = useAuthStore((s) => s.chooseFamily);
  const [mainnet, setMainnet] = useState<{ enabled: boolean; reason?: string }>({ enabled: false, reason: "Checking mainnet…" });
  // null until the server has said which network to start on (SOLANA_DEFAULT_NETWORK).
  const [chosen, setChosen] = useState<Cluster | null>(null);
  const [defaultNet, setDefaultNet] = useState<Cluster | null>(null);
  const cluster: Cluster = chosen ?? defaultNet ?? "devnet";
  const setCluster = setChosen;
  useEffect(() => {
    let live = true;
    fetchSolanaConfig()
      .then((c) => {
        if (!live) return;
        setMainnet(c.mainnet);
        setDefaultNet(c.defaultNetwork);
      })
      .catch(() => {
        if (!live) return;
        setMainnet({ enabled: false, reason: "Couldn't check mainnet. Devnet and testnet are available." });
        setDefaultNet("devnet");
      });
    return () => {
      live = false;
    };
  }, []);
  const [reload, setReload] = useState(0);
  const [overview, setOverview] = useState<Keyed<SolanaOverview> | null>(null);

  const [sizeKb, setSizeKb] = useState("300");
  const [usd, setUsd] = useState("");
  const [cost, setCost] = useState<Keyed<DeployCostResponse> | null>(null);

  const ovKey = `${cluster}:${reload}`;
  const netReady = chosen !== null || defaultNet !== null;
  useEffect(() => {
    if (!netReady) return;
    let live = true;
    fetchOverview(cluster, anonymous ? address : undefined)
      .then((data) => live && setOverview({ key: ovKey, data }))
      .catch((e: Error) => live && setOverview({ key: ovKey, error: e.message }));
    return () => {
      live = false;
    };
  }, [cluster, ovKey, netReady, anonymous, address]);

  const bytes = Math.round(Number(sizeKb) * 1024);
  const sizeOk = Number.isFinite(bytes) && bytes >= 1 && bytes <= 10 * 1024 * 1024;
  const costKey = `${cluster}:${bytes}`;
  useEffect(() => {
    if (!sizeOk || !netReady) return;
    let live = true;
    const t = setTimeout(() => {
      fetchDeployCost(cluster, bytes)
        .then((data) => live && setCost({ key: costKey, data }))
        .catch((e: Error) => live && setCost({ key: costKey, error: e.message }));
    }, 350); // wait for typing to settle
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [cluster, bytes, sizeOk, costKey, netReady]);

  const ov = overview?.key === ovKey ? overview : null;
  const c = cost?.key === costKey ? cost : null;
  const usdPerSol = Number(usd);
  const usdText = (lamports: number) => (usdPerSol > 0 ? ` ≈ $${((lamports / 1e9) * usdPerSol).toFixed(usdPerSol * (lamports / 1e9) < 1 ? 3 : 2)}` : "");

  return (
    <main className="min-h-dvh bg-[var(--bg-void)] p-4 sm:p-8">
      <div className="mx-auto w-full max-w-3xl space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[20px] font-semibold text-[var(--text-primary)]">Solana tools</h1>
            <p className="text-[12px] text-[var(--text-tertiary)] mt-0.5">
              {anonymous ? "Looking at" : "Signed in as"}{" "}
              <span className="font-mono text-[var(--text-secondary)]">{displayAddress(`sol:${address}`)}</span>
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div role="radiogroup" aria-label="Solana network" className="inline-flex rounded-md border border-[var(--border-hairline)] p-0.5 bg-[var(--bg-raised)]">
              {(["devnet", "testnet", "mainnet"] as const).map((k) => {
                const off = k === "mainnet" && !mainnet.enabled;
                return (
                  <button
                    key={k}
                    role="radio"
                    aria-checked={cluster === k}
                    aria-disabled={off}
                    disabled={off}
                    title={off ? mainnet.reason : undefined}
                    onClick={() => setCluster(k)}
                    className={`text-[11.5px] font-medium px-3 py-1 rounded ${cluster === k ? "bg-[var(--bg-void)] text-[var(--text-primary)]" : "text-[var(--text-tertiary)]"} ${off ? "opacity-40 cursor-not-allowed" : ""}`}
                  >
                    {k === "devnet" ? "Devnet" : k === "testnet" ? "Testnet" : "Mainnet"}
                  </button>
                );
              })}
            </div>
            {anonymous && onChangeAddress && (
              <button onClick={onChangeAddress} className="text-[12px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline">
                Change wallet
              </button>
            )}
            <button
              onClick={() => (anonymous ? chooseFamily(null) : void signOut())}
              className="text-[12px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline"
            >
              {anonymous ? "Use EVM instead" : "Sign out"}
            </button>
          </div>
        </header>

        {!mainnet.enabled && (
          <p role="status" className={`${card} text-[12px] text-[var(--text-secondary)] leading-snug`}>
            {mainnet.reason}
          </p>
        )}

        <section className={card} aria-labelledby="wallet-h">
          <div className="flex items-center justify-between">
            <h2 id="wallet-h" className={label}>Your wallet on {cluster}</h2>
            <button onClick={() => setReload((n) => n + 1)} aria-label="Refresh" className="p-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
              <RefreshCw size={13} />
            </button>
          </div>
          {!ov && <p role="status" className="text-[12px] text-[var(--text-tertiary)] mt-2">Loading…</p>}
          {ov?.error && <p role="alert" className="text-[12px] text-[var(--danger-text)] mt-2">{ov.error}</p>}
          {ov?.data && (
            <div className="mt-1 divide-y divide-[var(--border-hairline)]">
              <Row name="Balance" value={`${formatSol(ov.data.balanceLamports)} SOL`} />
              <Row name="Tokens and NFTs" value={ov.data.assets === null ? "n/a" : String(ov.data.assets)} hint={ov.data.assets === null ? "needs a Helius key" : undefined} />
              <Row name="Fee per compute unit (medium)" value={`${ov.data.priorityFees.levels.medium.toLocaleString()} µ-lamports`} hint={ov.data.priorityFees.source === "helius" ? "Helius estimate" : "recent network fees"} />
              <Row name="Fee per compute unit (high / very high)" value={`${ov.data.priorityFees.levels.high.toLocaleString()} / ${ov.data.priorityFees.levels.veryHigh.toLocaleString()}`} />
              {ov.data.provider === "public" && (
                <p className="pt-2 text-[11px] text-[var(--text-tertiary)]">Using Solana&apos;s public RPC. Add HELIUS_API_KEY on the server for reliable data.</p>
              )}
            </div>
          )}
        </section>

        <section className={card} aria-labelledby="cost-h">
          <h2 id="cost-h" className={label}>Deploy cost estimator</h2>
          <div className="mt-2 flex flex-wrap items-end gap-3">
            <label className="text-[11px] text-[var(--text-secondary)]">
              Compiled program size (KB)
              <input
                value={sizeKb}
                onChange={(e) => setSizeKb(e.target.value)}
                inputMode="decimal"
                className="mt-1 block w-32 bg-[var(--bg-base)] border border-[var(--border-hairline)] rounded px-2 py-1.5 text-[12.5px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
              />
            </label>
            <label className="text-[11px] text-[var(--text-secondary)]">
              SOL price in USD (optional)
              <input
                value={usd}
                onChange={(e) => setUsd(e.target.value)}
                inputMode="decimal"
                placeholder="e.g. 80"
                className="mt-1 block w-32 bg-[var(--bg-base)] border border-[var(--border-hairline)] rounded px-2 py-1.5 text-[12.5px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
              />
            </label>
          </div>
          {!sizeOk && <p role="alert" className="text-[12px] text-[var(--danger-text)] mt-2">Enter a size between 0.001 KB and 10,240 KB.</p>}
          {sizeOk && !c && <p role="status" className="text-[12px] text-[var(--text-tertiary)] mt-2">Calculating…</p>}
          {sizeOk && c?.error && <p role="alert" className="text-[12px] text-[var(--danger-text)] mt-2">{c.error}</p>}
          {sizeOk && c?.data && (
            <div className="mt-2 divide-y divide-[var(--border-hairline)]">
              <Row name="Program data account rent" hint="locked while the program exists" value={`${formatSol(c.data.lamports.programDataRent)} SOL${usdText(c.data.lamports.programDataRent)}`} />
              <Row name="Program account rent" value={`${formatSol(c.data.lamports.programAccountRent)} SOL`} />
              <Row name={`Network fees (${c.data.transactions} transactions)`} hint="before any priority fee" value={`${formatSol(c.data.lamports.fees)} SOL`} />
              <Row name="Total cost" value={`${formatSol(c.data.lamports.netCost)} SOL${usdText(c.data.lamports.netCost)}`} />
              <Row name="Wallet balance needed at the peak" hint={`includes a ${formatSol(c.data.lamports.bufferRent)} SOL buffer, refunded after deploy`} value={`${formatSol(c.data.lamports.peakBalance)} SOL${usdText(c.data.lamports.peakBalance)}`} />
              <p className="pt-2 text-[11px] text-[var(--text-tertiary)] leading-snug">
                Rent comes live from {cluster} and follows any network change. Most of it is recoverable by closing the program. Transaction count is approximate.
              </p>
            </div>
          )}
        </section>

        <p className="text-[11px] text-[var(--text-tertiary)] leading-snug px-1">
          Visual Solana program building isn&apos;t part of Flava yet. For EVM contracts, choose EVM from the start screen.
        </p>
      </div>
    </main>
  );
}
