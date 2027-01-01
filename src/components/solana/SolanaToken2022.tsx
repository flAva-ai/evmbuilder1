"use client";

import { useCallback, useState } from "react";
import { Coins, ExternalLink, FlaskConical } from "lucide-react";
import { signTransactionsWithWallet } from "@/lib/solana-wallet";
import type { DeployCluster, SolSimulation } from "@/lib/solana/deploy";
import { token2022Problems, type Launch2022Result, type Token2022Params } from "@/lib/solana/token2022";
import { SimResult } from "./SimResult";
import { PriorityFeePicker } from "./PriorityFeePicker";
import { useSolWallet } from "./useSolWallet";
import { Box, Busy, Note, Row, btnCls, inputCls, label, primaryBtn } from "../tools/parts";

type Cluster = "devnet" | "testnet" | "mainnet";
const loadWeb3 = () => import("@solana/web3.js");
const loadDeploy = () => import("@/lib/solana/deploy");
const loadT = () => import("@/lib/solana/token2022");
const explorer = (a: string, c: Cluster) => `https://explorer.solana.com/address/${a}${c === "mainnet" ? "" : `?cluster=${c}`}`;

export function SolanaToken2022() {
  const [cluster, setCluster] = useState<Cluster>("devnet");
  const [p, setP] = useState<Token2022Params>({ name: "My Token", symbol: "MTK", uri: "", decimals: 9, supply: "1000000", revokeMint: false, revokeFreeze: true, transferFeeBps: 0, transferFeeMax: "", nonTransferable: false });
  const set = <K extends keyof Token2022Params>(k: K, v: Token2022Params[K]) => setP((x) => ({ ...x, [k]: v }));
  const { wallet, bar, connectError } = useSolWallet("t22", "Connect a wallet to create the token.");
  const [confirm, setConfirm] = useState(false);
  const [priority, setPriority] = useState<number | null>(0);
  const onPriority = useCallback((m: number | null) => setPriority(m), []);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [done, setDone] = useState<Launch2022Result | null>(null);
  const [sim, setSim] = useState<SolSimulation | "unavailable" | null>(null);
  const problems = token2022Problems(p);

  async function run(dry: boolean) {
    setErr("");
    setDone(null);
    setSim(null);
    try {
      if (!wallet) throw new Error("Connect your wallet first.");
      if (problems.length) throw new Error(problems[0]);
      if (priority === null) throw new Error("Fix the priority fee, or set it to None.");
      if (!dry && cluster === "mainnet" && !confirm) throw new Error("Tick the box to confirm you are spending real SOL on mainnet.");
      const [web3, lib, t] = await Promise.all([loadWeb3(), loadDeploy(), loadT()]);
      const conn = lib.proxyConnection(cluster as DeployCluster);
      const me = new web3.PublicKey(wallet.address);
      if (dry) {
        setBusy("Simulating…");
        setSim((await t.simulateLaunch2022(conn, me, p)) ?? "unavailable");
      } else {
        setBusy("Confirm in your wallet…");
        setDone(await t.launchToken2022(conn, { publicKey: me, signAll: (txs) => signTransactionsWithWallet(wallet.w, txs) }, p, setBusy, priority ?? 0));
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message.split("\n")[0] : "Something went wrong.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-4 max-w-3xl" data-testid="sol-token2022">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        Token Extensions (Token-2022) add features the standard token doesn&apos;t have. The name, symbol and link are stored on the token itself. Pick a transfer fee that pays you on every transfer, or make the token impossible to transfer (for badges and memberships). Most wallets support these tokens, but some older apps and exchanges don&apos;t, so check where you need yours to work.
      </p>
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <div className={label}>Network</div>
          <select className={inputCls + " w-full flex-none"} value={cluster} onChange={(e) => setCluster(e.target.value as Cluster)} data-testid="t22-cluster">
            <option value="devnet">Devnet</option>
            <option value="testnet">Testnet</option>
            <option value="mainnet">Mainnet (real funds)</option>
          </select>
        </div>
        <div />
        <div>
          <div className={label}>Name</div>
          <input className={inputCls + " w-full"} value={p.name} onChange={(e) => set("name", e.target.value)} data-testid="t22-name" />
        </div>
        <div>
          <div className={label}>Symbol</div>
          <input className={inputCls + " w-full"} value={p.symbol} onChange={(e) => set("symbol", e.target.value)} data-testid="t22-symbol" />
        </div>
        <div>
          <div className={label}>Supply (whole tokens)</div>
          <input className={inputCls + " w-full"} value={p.supply} onChange={(e) => set("supply", e.target.value.trim())} inputMode="numeric" data-testid="t22-supply" />
        </div>
        <div>
          <div className={label}>Decimals</div>
          <input className={inputCls + " w-full"} value={p.decimals} onChange={(e) => set("decimals", Number(e.target.value))} inputMode="numeric" data-testid="t22-decimals" />
        </div>
        <div className="sm:col-span-2">
          <div className={label}>Metadata link (optional JSON with the image and description)</div>
          <input className={inputCls + " w-full"} value={p.uri} onChange={(e) => set("uri", e.target.value.trim())} placeholder="https://… or ipfs://…" data-testid="t22-uri" />
        </div>
        <div>
          <div className={label}>Transfer fee (%) (0 for none)</div>
          <input className={inputCls + " w-full"} value={p.transferFeeBps / 100} onChange={(e) => set("transferFeeBps", Math.round(Number(e.target.value) * 100))} inputMode="decimal" disabled={p.nonTransferable} data-testid="t22-fee" />
        </div>
        <div>
          <div className={label}>Most one transfer can pay (whole tokens, empty for no cap)</div>
          <input className={inputCls + " w-full"} value={p.transferFeeMax} onChange={(e) => set("transferFeeMax", e.target.value.trim())} inputMode="numeric" disabled={p.transferFeeBps === 0} data-testid="t22-fee-max" />
        </div>
      </div>
      <div className="space-y-2">
        <label className="flex items-start gap-2 text-[12px] text-[var(--text-primary)]">
          <input type="checkbox" className="mt-0.5" checked={p.nonTransferable} onChange={(e) => setP((x) => ({ ...x, nonTransferable: e.target.checked, transferFeeBps: e.target.checked ? 0 : x.transferFeeBps }))} data-testid="t22-nontransferable" />
          <span>Can&apos;t be transferred <span className="text-[var(--text-tertiary)]">(holders can&apos;t send it to anyone, only burn it)</span></span>
        </label>
        <label className="flex items-start gap-2 text-[12px] text-[var(--text-primary)]">
          <input type="checkbox" className="mt-0.5" checked={p.revokeMint} onChange={(e) => set("revokeMint", e.target.checked)} data-testid="t22-revoke-mint" />
          <span>Fix the supply forever <span className="text-[var(--text-tertiary)]">(revoke the mint authority)</span></span>
        </label>
        <label className="flex items-start gap-2 text-[12px] text-[var(--text-primary)]">
          <input type="checkbox" className="mt-0.5" checked={p.revokeFreeze} onChange={(e) => set("revokeFreeze", e.target.checked)} data-testid="t22-revoke-freeze" />
          <span>Never freeze holders <span className="text-[var(--text-tertiary)]">(no freeze authority is created)</span></span>
        </label>
      </div>
      {bar}
      {connectError && <Note tone="error">{connectError}</Note>}
      {cluster === "mainnet" && (
        <label className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
          <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} data-testid="t22-confirm" /> I understand this spends real SOL.
        </label>
      )}
      {problems.length > 0 && <Note tone="warn" testid="t22-problems">{problems.join(" ")}</Note>}
      {p.transferFeeBps > 0 && <Note>The fee is held in each holder&apos;s token account. You (as the fee authority) collect it later with a &quot;withdraw withheld tokens&quot; transaction. Flava doesn&apos;t build that one yet; use the spl-token command line or a Token Extensions app.</Note>}
      <PriorityFeePicker cluster={cluster} onChange={onPriority} disabled={!!busy} />
      <Note>Costs about 0.01 SOL in rent and fees. Extensions are fixed when the token is created and can&apos;t be added later. Revoking an authority is permanent.</Note>
      <div className="flex gap-2">
        <button className={primaryBtn} disabled={!!busy || problems.length > 0} onClick={() => void run(false)} data-testid="t22-launch">
          <Coins size={13} /> Create token
        </button>
        <button className={btnCls} disabled={!!busy || problems.length > 0} onClick={() => void run(true)} data-testid="t22-simulate">
          <FlaskConical size={12} /> Simulate
        </button>
      </div>
      {sim && <SimResult sim={sim} />}
      {busy && <Busy>{busy}</Busy>}
      {err && <Note tone="error" testid="t22-error">{err}</Note>}
      {done && (
        <Box testid="t22-done">
          <Note tone="ok">Token created.</Note>
          <Row k="Mint address" testid="t22-mint">{done.mint}</Row>
          <Row k="Your token account">{done.account}</Row>
          <a className="inline-flex items-center gap-1 text-[11.5px] text-[var(--text-secondary)] hover:underline mt-1" href={explorer(done.mint, cluster)} target="_blank" rel="noreferrer noopener">
            <ExternalLink size={11} /> View on Explorer
          </a>
        </Box>
      )}
    </div>
  );
}
