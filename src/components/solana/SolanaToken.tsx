"use client";

import { useState } from "react";
import { ExternalLink, Coins, FlaskConical, Wallet } from "lucide-react";
import { connectSolana, detectSolanaWallet, signTransactionsWithWallet, type DetectedSolanaWallet } from "@/lib/solana-wallet";
import type { DeployCluster } from "@/lib/solana/deploy";
import { tokenProblems, type LaunchResult, type TokenParams } from "@/lib/solana/token";
import { SimResult } from "./SimResult";
import { SolanaToken2022 } from "./SolanaToken2022";
import type { SolSimulation } from "@/lib/solana/deploy";
import { Box, Busy, Note, Row, btnCls, inputCls, label, primaryBtn } from "../tools/parts";

type Cluster = "devnet" | "testnet" | "mainnet";
const loadWeb3 = () => import("@solana/web3.js");
const loadDeploy = () => import("@/lib/solana/deploy");
const loadToken = () => import("@/lib/solana/token");
const explorer = (a: string, c: Cluster, kind: "address" | "tx" = "address") => `https://explorer.solana.com/${kind}/${a}${c === "mainnet" ? "" : `?cluster=${c}`}`;

export function SolanaToken() {
  const [kind, setKind] = useState<"standard" | "ext">("standard");
  const [cluster, setCluster] = useState<Cluster>("devnet");
  const [p, setP] = useState<TokenParams>({ name: "My Token", symbol: "MTK", uri: "", decimals: 9, supply: "1000000", revokeMint: false, revokeFreeze: true });
  const set = <K extends keyof TokenParams>(k: K, v: TokenParams[K]) => setP((x) => ({ ...x, [k]: v }));
  const [wallet, setWallet] = useState<{ w: DetectedSolanaWallet; address: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [done, setDone] = useState<LaunchResult | null>(null);
  const [sim, setSim] = useState<SolSimulation | "unavailable" | null>(null);
  const problems = tokenProblems(p);

  async function connect() {
    setErr("");
    const w = detectSolanaWallet();
    if (!w) return setErr("No Solana wallet found. Install Phantom, Solflare or Backpack and reload.");
    try {
      setWallet({ w, address: await connectSolana(w) });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "The wallet didn't connect.");
    }
  }

  async function simulate() {
    setErr("");
    setDone(null);
    setSim(null);
    try {
      if (!wallet) throw new Error("Connect your wallet first.");
      if (problems.length) throw new Error(problems[0]);
      setBusy("Simulating…");
      const [web3, lib, tok] = await Promise.all([loadWeb3(), loadDeploy(), loadToken()]);
      const r = await tok.simulateLaunch(lib.proxyConnection(cluster as DeployCluster), new web3.PublicKey(wallet.address), p);
      setSim(r ?? "unavailable");
    } catch (e) {
      setErr(e instanceof Error ? e.message.split("\n")[0] : "Something went wrong.");
    } finally {
      setBusy("");
    }
  }

  async function launch() {
    setErr("");
    setDone(null);
    setSim(null);
    try {
      if (!wallet) throw new Error("Connect your wallet first.");
      if (problems.length) throw new Error(problems[0]);
      if (cluster === "mainnet" && !confirm) throw new Error("Tick the box to confirm you are spending real SOL on mainnet.");
      const [web3, lib, tok] = await Promise.all([loadWeb3(), loadDeploy(), loadToken()]);
      const conn = lib.proxyConnection(cluster as DeployCluster);
      const me = new web3.PublicKey(wallet.address);
      setBusy("Confirm in your wallet…");
      const res = await tok.launchToken(conn, { publicKey: me, signAll: (txs) => signTransactionsWithWallet(wallet.w, txs) }, p, setBusy);
      setDone(res);
    } catch (e) {
      setErr(e instanceof Error ? e.message.split("\n")[0] : "Something went wrong.");
    } finally {
      setBusy("");
    }
  }

  const picker = (
    <div className="max-w-3xl mb-3 flex items-center gap-2" role="group" aria-label="Token type">
      <button className={btnCls + (kind === "standard" ? " ring-1 ring-[var(--text-secondary)]" : "")} onClick={() => setKind("standard")} aria-pressed={kind === "standard"} data-testid="stok-kind-standard">Standard token</button>
      <button className={btnCls + (kind === "ext" ? " ring-1 ring-[var(--text-secondary)]" : "")} onClick={() => setKind("ext")} aria-pressed={kind === "ext"} data-testid="stok-kind-ext">Token Extensions (transfer fee, soulbound)</button>
    </div>
  );
  if (kind === "ext") return <>{picker}<SolanaToken2022 /></>;
  return (
    <>
    {picker}
    <div className="space-y-4 max-w-3xl" data-testid="sol-token">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">Create a standard SPL token with a name and symbol that wallets show. You get the whole supply in your wallet. No program is needed.</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <div className={label}>Network</div>
          <select className={inputCls + " w-full flex-none"} value={cluster} onChange={(e) => setCluster(e.target.value as Cluster)} data-testid="stok-cluster">
            <option value="devnet">Devnet</option>
            <option value="testnet">Testnet</option>
            <option value="mainnet">Mainnet (real funds)</option>
          </select>
        </div>
        <div />
        <div>
          <div className={label}>Name</div>
          <input className={inputCls + " w-full"} value={p.name} onChange={(e) => set("name", e.target.value)} data-testid="stok-name" />
        </div>
        <div>
          <div className={label}>Symbol</div>
          <input className={inputCls + " w-full"} value={p.symbol} onChange={(e) => set("symbol", e.target.value)} data-testid="stok-symbol" />
        </div>
        <div>
          <div className={label}>Supply (whole tokens)</div>
          <input className={inputCls + " w-full"} value={p.supply} onChange={(e) => set("supply", e.target.value.trim())} inputMode="numeric" data-testid="stok-supply" />
        </div>
        <div>
          <div className={label}>Decimals</div>
          <input className={inputCls + " w-full"} value={p.decimals} onChange={(e) => set("decimals", Number(e.target.value))} inputMode="numeric" data-testid="stok-decimals" />
        </div>
        <div className="sm:col-span-2">
          <div className={label}>Metadata link (optional JSON with the image and description)</div>
          <input className={inputCls + " w-full"} value={p.uri} onChange={(e) => set("uri", e.target.value.trim())} placeholder="https://… or ipfs://…" data-testid="stok-uri" />
        </div>
      </div>
      <div className="space-y-2">
        <label className="flex items-start gap-2 text-[12px] text-[var(--text-primary)]">
          <input type="checkbox" className="mt-0.5" checked={p.revokeMint} onChange={(e) => set("revokeMint", e.target.checked)} data-testid="stok-revoke-mint" />
          <span>Fix the supply forever <span className="text-[var(--text-tertiary)]">(revoke the mint authority, so no more can ever be created)</span></span>
        </label>
        <label className="flex items-start gap-2 text-[12px] text-[var(--text-primary)]">
          <input type="checkbox" className="mt-0.5" checked={p.revokeFreeze} onChange={(e) => set("revokeFreeze", e.target.checked)} data-testid="stok-revoke-freeze" />
          <span>Never freeze holders <span className="text-[var(--text-tertiary)]">(revoke the freeze authority; buyers look for this)</span></span>
        </label>
      </div>
      {!wallet ? (
        <div className="flex items-center gap-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 py-3">
          <Wallet size={15} className="text-[var(--text-tertiary)] shrink-0" />
          <p className="text-[12px] text-[var(--text-secondary)] flex-1">Connect a wallet to create the token.</p>
          <button className={primaryBtn} onClick={() => void connect()} data-testid="stok-connect">Connect</button>
        </div>
      ) : (
        <p className="text-[11px] font-mono text-[var(--text-tertiary)]">Connected: {wallet.address}</p>
      )}
      {cluster === "mainnet" && (
        <label className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
          <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} data-testid="stok-confirm" /> I understand this spends real SOL.
        </label>
      )}
      {problems.length > 0 && <Note tone="warn" testid="stok-problems">{problems.join(" ")}</Note>}
      <Note>Costs about 0.01 SOL in rent and fees (the mint, your token account and the metadata). Revoking an authority is permanent.</Note>
      <button className={primaryBtn} disabled={!!busy || problems.length > 0} onClick={() => void launch()} data-testid="stok-launch">
        <Coins size={13} /> Create token
      </button>
      <button className={btnCls + " ml-2"} disabled={!!busy || problems.length > 0} onClick={() => void simulate()} data-testid="stok-simulate">
        <FlaskConical size={12} /> Simulate
      </button>
      {sim && <SimResult sim={sim} />}
      {busy && <Busy>{busy}</Busy>}
      {err && <Note tone="error" testid="stok-error">{err}</Note>}
      {done && (
        <Box testid="stok-done">
          <Note tone="ok">Token created.</Note>
          <Row k="Mint address" testid="stok-mint">{done.mint}</Row>
          <Row k="Your token account">{done.account}</Row>
          <a className="inline-flex items-center gap-1 text-[11.5px] text-[var(--text-secondary)] hover:underline mt-1" href={explorer(done.mint, cluster)} target="_blank" rel="noreferrer noopener">
            <ExternalLink size={11} /> View on Explorer
          </a>
        </Box>
      )}
    </div>
    </>
  );
}
