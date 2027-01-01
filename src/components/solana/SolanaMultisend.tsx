"use client";

import { useCallback, useMemo, useState } from "react";
import { Send } from "lucide-react";
import { signTransactionsWithWallet } from "@/lib/solana-wallet";
import type { DeployCluster } from "@/lib/solana/deploy";
import { MAX_RECIPIENTS, SEND_UNIT_LIMIT, formatUnits, parseRecipients, type Recipient, type SendProgress, type SplMint } from "@/lib/solana/spl-send";
import { PriorityFeePicker } from "./PriorityFeePicker";
import { useSolWallet } from "./useSolWallet";
import { Box, Busy, Note, Row, inputCls, label, primaryBtn } from "../tools/parts";

type Cluster = "devnet" | "testnet" | "mainnet";
const loadWeb3 = () => import("@solana/web3.js");
const loadDeploy = () => import("@/lib/solana/deploy");
const loadSend = () => import("@/lib/solana/spl-send");

export function SolanaMultisend() {
  const [cluster, setCluster] = useState<Cluster>("devnet");
  const [mintText, setMintText] = useState("");
  const [list, setList] = useState("");
  const { wallet, bar, connectError } = useSolWallet("ssend", "Connect the wallet that holds the tokens.");
  const [confirm, setConfirm] = useState(false);
  const [priority, setPriority] = useState<number | null>(0);
  const onPriority = useCallback((m: number | null) => setPriority(m), []);
  const [mint, setMint] = useState<(SplMint & { address: string; balance: bigint }) | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [prog, setProg] = useState<SendProgress | null>(null);

  const parsed = useMemo(() => (mint ? parseRecipients(list, mint.decimals) : null), [list, mint]);
  const over = parsed && mint ? parsed.total > mint.balance : false;

  async function lookup() {
    setErr("");
    setMint(null);
    setProg(null);
    try {
      if (!wallet) throw new Error("Connect your wallet first.");
      setBusy("Reading the token…");
      const [web3, lib, s] = await Promise.all([loadWeb3(), loadDeploy(), loadSend()]);
      const conn = lib.proxyConnection(cluster as DeployCluster);
      let key;
      try { key = new web3.PublicKey(mintText.trim()); } catch { throw new Error("Enter the token's mint address."); }
      const m = await s.readMint(conn, key);
      if ("error" in m) throw new Error(m.error);
      const balance = await s.balanceOf(conn, new web3.PublicKey(wallet.address), key, m.program);
      setMint({ ...m, address: key.toBase58(), balance });
    } catch (e) {
      setErr(e instanceof Error ? e.message.split("\n")[0] : "Couldn't read the token.");
    } finally {
      setBusy("");
    }
  }

  async function send(rows: Recipient[]) {
    setErr("");
    setProg(null);
    try {
      if (!wallet || !mint) throw new Error("Connect your wallet and look up the token first.");
      if (!rows.length) throw new Error("Add at least one recipient.");
      if (priority === null) throw new Error("Fix the priority fee, or set it to None.");
      if (cluster === "mainnet" && !confirm) throw new Error("Tick the box to confirm you are sending real tokens on mainnet.");
      const [web3, lib, s] = await Promise.all([loadWeb3(), loadDeploy(), loadSend()]);
      const conn = lib.proxyConnection(cluster as DeployCluster);
      setBusy("Confirm in your wallet…");
      const res = await s.sendTokens(conn, { publicKey: new web3.PublicKey(wallet.address), signAll: (txs) => signTransactionsWithWallet(wallet.w, txs) }, new web3.PublicKey(mint.address), mint, rows, setProg, priority ?? 0);
      setProg(res);
      if (res.error) setErr(res.error);
    } catch (e) {
      setErr(e instanceof Error ? e.message.split("\n")[0] : "Something went wrong.");
    } finally {
      setBusy("");
    }
  }

  const ready = !!parsed && parsed.errors.length === 0 && parsed.rows.length > 0 && !over;
  return (
    <div className="space-y-4 max-w-3xl" data-testid="sol-multisend">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        Send a token you hold to many wallets at once, for airdrops, rewards or payouts. Token accounts are created for recipients who don&apos;t have one, and you pay that rent (about 0.002 SOL each). Works with standard tokens and Token-2022 tokens.
      </p>
      <div className="grid sm:grid-cols-3 gap-3">
        <select className={inputCls + " w-full flex-none"} value={cluster} onChange={(e) => { setCluster(e.target.value as Cluster); setMint(null); }} aria-label="Network" data-testid="ssend-cluster">
          <option value="devnet">Devnet</option>
          <option value="testnet">Testnet</option>
          <option value="mainnet">Mainnet (real funds)</option>
        </select>
        <input className={inputCls + " sm:col-span-2"} value={mintText} onChange={(e) => { setMintText(e.target.value); setMint(null); }} placeholder="Token mint address" aria-label="Token mint" data-testid="ssend-mint" />
      </div>
      {bar}
      {connectError && <Note tone="error">{connectError}</Note>}
      <button className={primaryBtn} disabled={!!busy || !wallet || !mintText.trim()} onClick={() => void lookup()} data-testid="ssend-lookup">Look up token</button>
      {mint && (
        <Box testid="ssend-token">
          <Row k="Program">{mint.is2022 ? "Token-2022" : "Standard token"}</Row>
          <Row k="Decimals">{mint.decimals}</Row>
          <Row k="You hold" testid="ssend-balance">{formatUnits(mint.balance, mint.decimals)}</Row>
          {mint.is2022 && <Note>If this token has a transfer fee, each recipient receives the amount minus the fee.</Note>}
        </Box>
      )}
      {mint && (
        <>
          <div>
            <div className={label}>Recipients: one per line, &quot;wallet address, amount&quot; (up to {MAX_RECIPIENTS})</div>
            <textarea className={inputCls + " w-full h-40 font-mono"} value={list} onChange={(e) => setList(e.target.value)} spellCheck={false} data-testid="ssend-list" aria-label="Recipients" />
          </div>
          {parsed && parsed.errors.length > 0 && (
            <ul className="space-y-0.5" data-testid="ssend-errors">
              {parsed.errors.slice(0, 8).map((e) => <li key={e}><Note tone="error">{e}</Note></li>)}
              {parsed.errors.length > 8 && <li><Note tone="error">…and {parsed.errors.length - 8} more.</Note></li>}
            </ul>
          )}
          {parsed && parsed.rows.length > 0 && (
            <Note tone={over ? "error" : "info"} testid="ssend-summary">
              {parsed.rows.length} recipient{parsed.rows.length === 1 ? "" : "s"}, {formatUnits(parsed.total, mint.decimals)} in total.{over ? " That is more than you hold." : ""}
            </Note>
          )}
          {cluster === "mainnet" && (
            <label className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
              <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} data-testid="ssend-confirm" /> I checked the list. Sent tokens can&apos;t be taken back.
            </label>
          )}
          <PriorityFeePicker cluster={cluster} onChange={onPriority} unitsPerTx={SEND_UNIT_LIMIT} disabled={!!busy} />
          <button className={primaryBtn} disabled={!!busy || !ready} onClick={() => void send(parsed?.rows ?? [])} data-testid="ssend-send">
            <Send size={13} /> Send
          </button>
        </>
      )}
      {busy && <Busy>{prog ? `Sent ${prog.done} of ${prog.total}…` : busy}</Busy>}
      {err && <Note tone="error" testid="ssend-error">{err}</Note>}
      {prog && !busy && (
        <Box testid="ssend-done">
          <Note tone={prog.failed.length ? "warn" : "ok"}>{prog.failed.length ? `Stopped after ${prog.done} of ${prog.total}. Nothing after the failure was sent.` : `Sent to all ${prog.total} recipients in ${prog.signatures.length} transactions.`}</Note>
          {prog.failed.length > 0 && (
            <>
              <Note>These {prog.failed.length} are still unsent. Copy them back into the list to try again; the ones already paid are not in it.</Note>
              <button className="text-[11.5px] underline text-[var(--text-secondary)]" onClick={() => mint && setList(prog.failed.map((r) => `${r.address}, ${formatUnits(r.amount, mint.decimals)}`).join("\n"))} data-testid="ssend-retry-list">Put the unsent ones back in the list</button>
            </>
          )}
        </Box>
      )}
    </div>
  );
}
