"use client";

import { SecurityNotice } from "@/components/lint/SecurityNotice";
import { lintAnchor } from "@/lib/lint/anchor-lint";
import { trackDeploy } from "@/lib/analytics";
import { recordDeployment } from "@/lib/deployments";
import { buildInCloud, cloudBuildAvailable } from "@/lib/solana/cloud-build";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, ExternalLink, KeyRound, Loader2, Rocket, Upload, Wallet as WalletIcon } from "lucide-react";
import type { Keypair, PublicKey } from "@solana/web3.js";
import type { AnchorResult } from "@/lib/solana/anchor-compiler";
import { useFlowStore } from "@/lib/flow-store";
import { downloadBlob } from "@/lib/export-project";
import { connectSolana, detectSolanaWallet, signTransactionsWithWallet, type DetectedSolanaWallet } from "@/lib/solana-wallet";
import { fetchDeployCost, formatSol, type DeployCostResponse } from "@/lib/solana-api";
import { PROGRAM_ACCOUNT_BYTES } from "@/lib/solana/loader-v3";
import { PriorityFeePicker } from "./PriorityFeePicker";
import { DEFAULT_UNIT_LIMIT, priorityLamports } from "@/lib/solana/priority";
import type { DeployCluster, DeployEvent, DeployResult } from "@/lib/solana/deploy";

const loadWeb3 = () => import("@solana/web3.js");
const loadDeploy = () => import("@/lib/solana/deploy");

interface Step {
  id: string;
  label: string;
  status: "active" | "done" | "error";
  signature?: string;
}

const btn = "flex items-center gap-1.5 text-[12px] font-medium px-3 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors";
const primary = "flex items-center gap-1.5 text-[12.5px] font-semibold px-4 py-2 rounded-md bg-[var(--accent-avax)] text-white hover:bg-[var(--accent-avax)]/85 disabled:opacity-40 disabled:cursor-not-allowed";

function Card({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
      <h3 className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)] mb-3">
        <span className="w-5 h-5 rounded-full bg-[var(--bg-raised)] text-[10.5px] text-[var(--text-secondary)] flex items-center justify-center">{n}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

export function SolanaDeployPanel({ result, programNodeId }: { result: AnchorResult; programNodeId: string | null }) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const [cluster, setCluster] = useState<DeployCluster>("devnet");
  /** Priority fee in micro-lamports per unit; 0 none; null while the custom box is invalid. */
  const [priority, setPriority] = useState<number | null>(0);
  const onPriority = useCallback((m: number | null) => setPriority(m), []);
  const [so, setSo] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [soError, setSoError] = useState<string | null>(null);
  const [cloud, setCloud] = useState<{ available: boolean; busy: boolean; log: string; status: string; error: string | null }>({ available: false, busy: false, log: "", status: "", error: null });
  useEffect(() => {
    let live = true;
    void cloudBuildAvailable().then((a) => live && setCloud((c) => ({ ...c, available: a })));
    return () => { live = false; };
  }, []);
  async function buildCloud() {
    setCloud((c) => ({ ...c, busy: true, log: "", status: "queued", error: null }));
    try {
      const out = await buildInCloud(result, (log, status) => setCloud((c) => ({ ...c, log, status })));
      const lib = await loadDeploy();
      const err = lib.validateProgramBinary(out.bytes);
      setSoError(err);
      setSo(err ? null : { name: out.name, bytes: out.bytes });
      setCloud((c) => ({ ...c, busy: false, status: "done" }));
    } catch (e) {
      setCloud((c) => ({ ...c, busy: false, error: e instanceof Error ? e.message : "The build failed." }));
    }
  }
  const [keypair, setKeypair] = useState<Keypair | null>(null);
  const [kpError, setKpError] = useState<string | null>(null);
  const [wallet, setWallet] = useState<{ w: DetectedSolanaWallet; address: string } | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [balance, setBalance] = useState<{ key: string; lamports: number } | null>(null);
  const [exists, setExists] = useState<{ key: string; value: boolean } | null>(null);
  const [quote, setQuote] = useState<{ key: string; data?: DeployCostResponse; error?: string } | null>(null);
  const [grow, setGrow] = useState(false);
  const [steps, setSteps] = useState<Step[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState<DeployResult | null>(null);
  const [failure, setFailure] = useState<{ message: string; buffer?: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const soInput = useRef<HTMLInputElement>(null);
  const kpInput = useRef<HTMLInputElement>(null);

  const programId = result.programId;
  const lintReport = useMemo(() => (result.idl ? lintAnchor(result.rust) : null), [result]);
  const len = so?.bytes.length ?? 0;
  const maxLen = grow ? len * 2 : len;
  const compileOk = !!result.idl && result.errors.length === 0;
  const keypairId = keypair?.publicKey.toBase58() ?? null;
  const idMismatch = !!keypairId && keypairId !== programId;
  const addr = wallet?.address ?? "";

  // on-chain state of this program ID, and the wallet's balance
  const existsKey = `${cluster}:${programId}`;
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [web3, lib] = await Promise.all([loadWeb3(), loadDeploy()]);
        const conn = lib.proxyConnection(cluster);
        const info = await conn.getAccountInfo(new web3.PublicKey(programId), "confirmed");
        if (!cancelled) setExists({ key: existsKey, value: !!info });
      } catch {
        if (!cancelled) setExists({ key: existsKey, value: false });
      }
    })();
    return () => { cancelled = true; };
  }, [existsKey, cluster, programId]);
  const isUpgrade = exists?.key === existsKey && exists.value;

  const balanceKey = `${cluster}:${addr}`;
  const refreshBalance = async () => {
    if (!addr) return;
    try {
      const [web3, lib] = await Promise.all([loadWeb3(), loadDeploy()]);
      const lamports = await lib.proxyConnection(cluster).getBalance(new web3.PublicKey(addr), "confirmed");
      setBalance({ key: balanceKey, lamports });
    } catch {
      setBalance(null);
    }
  };
  useEffect(() => {
    if (!addr) return;
    let cancelled = false;
    (async () => {
      try {
        const [web3, lib] = await Promise.all([loadWeb3(), loadDeploy()]);
        const lamports = await lib.proxyConnection(cluster).getBalance(new web3.PublicKey(addr), "confirmed");
        if (!cancelled) setBalance({ key: balanceKey, lamports });
      } catch {
        if (!cancelled) setBalance(null);
      }
    })();
    return () => { cancelled = true; };
  }, [balanceKey, cluster, addr]);
  const lamportsNow = balance?.key === balanceKey ? balance.lamports : null;

  // live cost quote
  const quoteKey = len ? `${cluster}:${len}:${maxLen}` : "";
  useEffect(() => {
    if (!quoteKey) return;
    let cancelled = false;
    fetchDeployCost(cluster, len, maxLen)
      .then((data) => !cancelled && setQuote({ key: quoteKey, data }))
      .catch((e) => !cancelled && setQuote({ key: quoteKey, error: e instanceof Error ? e.message : String(e) }));
    return () => { cancelled = true; };
  }, [quoteKey, cluster, len, maxLen]);
  const q = quote?.key === quoteKey ? quote : null;
  const priorityExtra = q?.data && priority ? priorityLamports(priority, DEFAULT_UNIT_LIMIT) * q.data.transactions : 0;
  const needed = q?.data ? (isUpgrade ? q.data.lamports.bufferRent + q.data.lamports.fees : q.data.lamports.peakBalance) + priorityExtra : null;
  const short = lamportsNow !== null && needed !== null && lamportsNow < needed;

  async function pickSo(file: File | undefined) {
    if (!file) return;
    const lib = await loadDeploy();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const err = lib.validateProgramBinary(bytes);
    setSoError(err);
    setSo(err ? null : { name: file.name, bytes });
  }

  async function pickKeypair(file: File | undefined) {
    if (!file) return;
    try {
      const lib = await loadDeploy();
      setKeypair(lib.parseKeypairJson(await file.text()));
      setKpError(null);
    } catch (e) {
      setKeypair(null);
      setKpError(e instanceof Error ? e.message : String(e));
    }
  }

  async function generateKeypair() {
    const web3 = await loadWeb3();
    const kp = web3.Keypair.generate();
    downloadBlob(new Blob([JSON.stringify(Array.from(kp.secretKey))], { type: "application/json" }), `${result.programName}-keypair.json`);
    if (programNodeId) updateNodeData(programNodeId, { programId: kp.publicKey.toBase58() });
    setKeypair(kp);
    setKpError(null);
    setNote(`New program ID ${kp.publicKey.toBase58()} is on the Program node. Put ${result.programName}-keypair.json in target/deploy/, export the project again, and run anchor build so the compiled program carries this ID.`);
  }

  async function connect() {
    setWalletError(null);
    const w = detectSolanaWallet();
    if (!w) return setWalletError("No Solana wallet found. Install Phantom, Solflare or Backpack and reload.");
    try {
      setWallet({ w, address: await connectSolana(w) });
    } catch (e) {
      setWalletError(e instanceof Error ? e.message : "The wallet didn't connect.");
    }
  }

  async function airdrop() {
    if (!wallet) return;
    setNote(null);
    try {
      const [web3, lib] = await Promise.all([loadWeb3(), loadDeploy()]);
      await lib.proxyConnection(cluster).requestAirdrop(new web3.PublicKey(wallet.address), 2_000_000_000);
      setNote("Requested 2 SOL from the faucet. It can take a few seconds; the faucet is rate limited, so try later if it says no.");
      setTimeout(() => void refreshBalance(), 4000);
    } catch (e) {
      setNote(`The faucet said no: ${e instanceof Error ? e.message : String(e)}. Try faucet.solana.com instead.`);
    }
  }

  const onEvent = (e: DeployEvent) => {
    if (e.type === "progress") return setProgress({ done: e.done, total: e.total });
    setSteps((prev) => {
      const i = prev.findIndex((s) => s.id === e.id);
      const next: Step = { id: e.id, label: e.label, status: e.status, signature: e.signature };
      return i < 0 ? [...prev, next] : prev.map((s, j) => (j === i ? { ...s, ...next, signature: e.signature ?? s.signature } : s));
    });
  };

  async function run(resumeBuffer?: string) {
    if (!so || !wallet) return;
    setRunning(true);
    setDone(null);
    setFailure(null);
    setNote(null);
    setSteps([]);
    setProgress(null);
    abort.current = new AbortController();
    try {
      const [web3, lib] = await Promise.all([loadWeb3(), loadDeploy()]);
      const conn = lib.proxyConnection(cluster);
      const signer = {
        publicKey: new web3.PublicKey(wallet.address) as PublicKey,
        signAll: (txs: import("@solana/web3.js").Transaction[]) => signTransactionsWithWallet(wallet.w, txs),
      };
      const res = await lib.deployProgram({
        cluster, conn, wallet: signer, program: so.bytes,
        programKeypair: isUpgrade ? null : keypair,
        programId: new web3.PublicKey(programId),
        maxDataLen: isUpgrade ? len : maxLen,
        resumeBuffer: resumeBuffer ? new web3.PublicKey(resumeBuffer) : undefined,
        emit: onEvent,
        signal: abort.current.signal,
        priorityMicroLamports: priority ?? 0,
      });
      setDone(res);
      trackDeploy({ family: "solana", network: cluster, ok: true, ref: programId, label: result.programName });
      recordDeployment({ family: "solana", network: cluster, networkLabel: cluster === "devnet" ? "Devnet" : "Testnet", address: programId, name: result.programName });
      void refreshBalance();
    } catch (e) {
      const err = e as { message?: string; buffer?: string };
      if (!/reject|denied|cancel|abort/i.test(err.message ?? "")) trackDeploy({ family: "solana", network: cluster, ok: false, ref: programId });
      setFailure({ message: err.message ?? "The deploy failed.", buffer: err.buffer });
    } finally {
      setRunning(false);
    }
  }

  async function closeBuffer() {
    if (!failure?.buffer || !wallet) return;
    setRunning(true);
    try {
      const [web3, lib] = await Promise.all([loadWeb3(), loadDeploy()]);
      await lib.reclaimBuffer(lib.proxyConnection(cluster), { publicKey: new web3.PublicKey(wallet.address), signAll: (txs) => signTransactionsWithWallet(wallet.w, txs) }, new web3.PublicKey(failure.buffer));
      setFailure(null);
      setNote("Buffer closed and its SOL returned to your wallet.");
      void refreshBalance();
    } catch (e) {
      setNote(`Couldn't close the buffer: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setRunning(false);
    }
  }

  const blockers = useMemo(() => {
    const b: string[] = [];
    if (!compileOk) b.push("Fix the errors in the Code tab first.");
    if (!so) b.push("Choose the compiled program (.so).");
    if (!isUpgrade && !keypair) b.push("Choose the program keypair, or generate one.");
    if (idMismatch) b.push("The keypair doesn't match the program ID in the diagram.");
    if (!wallet) b.push("Connect your wallet.");
    if (priority === null) b.push("Fix the priority fee, or set it to None.");
    if (short) b.push("Your wallet balance is too low.");
    return b;
  }, [compileOk, so, isUpgrade, keypair, idMismatch, wallet, short, priority]);

  return (
    <div className="h-full overflow-y-auto thin-scroll" data-testid="solana-deploy" data-tour="deploy-panel">
      <div className="max-w-3xl mx-auto p-4 sm:p-6 space-y-4">
        <SecurityNotice report={lintReport} />
        <header>
          <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">Deploy to Solana</h2>
          <p className="text-[12.5px] text-[var(--text-secondary)] mt-1 leading-snug">
            Flava writes the Rust; <span className="font-mono">anchor build</span> compiles it into a <span className="font-mono">.so</span> on your machine; this sends that file to the network with your wallet. Devnet and testnet only. Your keypair file is read in this browser and never uploaded.
          </p>
        </header>

        <Card n={1} title="Network">
          <div className="flex gap-2" role="radiogroup" aria-label="Network">
            {(["devnet", "testnet"] as const).map((c) => (
              <label key={c} className={`cursor-pointer text-[12px] px-3 py-1.5 rounded-md border ${cluster === c ? "border-[var(--accent-avax)] text-[var(--text-primary)]" : "border-[var(--border-hairline)] text-[var(--text-secondary)]"}`}>
                <input type="radio" className="sr-only" name="deploy-cluster" checked={cluster === c} disabled={running} onChange={() => setCluster(c)} />
                {c === "devnet" ? "Devnet" : "Testnet"}
              </label>
            ))}
          </div>
          <p className="text-[11.5px] text-[var(--text-tertiary)] mt-2">Program ID <span className="font-mono text-[var(--text-secondary)] break-all">{programId}</span>{" "}
            {exists?.key === existsKey && <span data-testid="deploy-mode" className="ml-1 text-[var(--text-secondary)]">{isUpgrade ? "· already on this network: this will upgrade it" : "· not on this network yet: first deploy"}</span>}
          </p>
        </Card>

        <Card n={2} title="Your build">
          <div className="space-y-3">
            <div className="flex items-center gap-2 flex-wrap">
              <button className={btn} onClick={() => soInput.current?.click()}><Upload size={13} /> Choose .so</button>
              <input ref={soInput} type="file" hidden aria-label="Compiled program" accept=".so,application/octet-stream" onChange={(e) => { void pickSo(e.target.files?.[0]); e.target.value = ""; }} />
              <span className="text-[12px] text-[var(--text-secondary)]">{so ? `${so.name} · ${len.toLocaleString()} bytes` : <>from <span className="font-mono">target/deploy/{result.programName}.so</span></>}</span>
            </div>
            {soError && <p role="alert" className="text-[12px] text-[var(--danger-soft)]">{soError}</p>}
            {cloud.available && (
              <div className="space-y-1.5" data-testid="cloud-build">
                <div className="flex items-center gap-2 flex-wrap">
                  <button className={btn} disabled={cloud.busy} onClick={() => void buildCloud()} data-testid="cloud-build-run">
                    {cloud.busy ? <Loader2 size={13} className="animate-spin" /> : <Rocket size={13} />} Build it for me
                  </button>
                  <span className="text-[11.5px] text-[var(--text-tertiary)]">Compiles on our build server, so you don&apos;t need Rust installed. Counts toward your monthly builds.</span>
                </div>
                {cloud.status && cloud.status !== "done" && !cloud.error && <p className="text-[11.5px] text-[var(--text-secondary)]" data-testid="cloud-build-status">Build {cloud.status}…</p>}
                {cloud.log && <pre className="max-h-40 overflow-auto rounded-md bg-[var(--bg-void)] border border-[var(--border-hairline)] p-2 text-[10.5px] text-[var(--text-secondary)] whitespace-pre-wrap" data-testid="cloud-build-log">{cloud.log}</pre>}
                {cloud.error && <p role="alert" className="text-[12px] text-[var(--danger-soft)]" data-testid="cloud-build-error">{cloud.error}</p>}
              </div>
            )}

            {!isUpgrade && (
              <div className="flex items-center gap-2 flex-wrap">
                <button className={btn} onClick={() => kpInput.current?.click()}><KeyRound size={13} /> Choose keypair</button>
                <input ref={kpInput} type="file" hidden aria-label="Program keypair" accept=".json,application/json" onChange={(e) => { void pickKeypair(e.target.files?.[0]); e.target.value = ""; }} />
                <button className={btn} onClick={() => void generateKeypair()} disabled={!programNodeId} title="Makes a new program ID, puts it on the Program node and downloads its keypair">Generate new</button>
                <span className="text-[12px] text-[var(--text-secondary)] break-all">{keypairId ? <>ID <span className="font-mono">{keypairId}</span></> : <>from <span className="font-mono">target/deploy/{result.programName}-keypair.json</span></>}</span>
              </div>
            )}
            {kpError && <p role="alert" className="text-[12px] text-[var(--danger-soft)]">{kpError}</p>}
            {idMismatch && (
              <div role="alert" className="text-[12px] text-[var(--accent-warn)] flex items-start gap-1.5">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                <span>This keypair is for {keypairId}, but the diagram says {programId}. The compiled program must contain the same ID.{" "}
                  {programNodeId && <button className="underline" onClick={() => updateNodeData(programNodeId, { programId: keypairId })}>Use this keypair&apos;s ID in the diagram</button>} (then export and run anchor build again).</span>
              </div>
            )}
            {so && !isUpgrade && (
              <label className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                <input type="checkbox" checked={grow} onChange={(e) => setGrow(e.target.checked)} />
                Reserve double the space so later versions can be larger (costs more rent)
              </label>
            )}
          </div>
        </Card>

        <Card n={3} title="Wallet and cost">
          <div className="flex items-center gap-2 flex-wrap">
            {wallet ? (
              <span className="flex items-center gap-1.5 text-[12px] text-[var(--text-primary)]"><Check size={13} className="text-[var(--accent-sol)]" />{wallet.w.name}: <span className="font-mono">{addr.slice(0, 4)}…{addr.slice(-4)}</span></span>
            ) : (
              <button className={btn} onClick={() => void connect()}><WalletIcon size={13} /> Connect wallet</button>
            )}
            {wallet && <button className={btn} onClick={() => void airdrop()}>Get test SOL</button>}
            {lamportsNow !== null && <span className="text-[12px] text-[var(--text-secondary)]" data-testid="deploy-balance">Balance {formatSol(lamportsNow)} SOL</span>}
          </div>
          {walletError && <p role="alert" className="text-[12px] text-[var(--danger-soft)] mt-2">{walletError}</p>}
          {q?.error && <p className="text-[12px] text-[var(--danger-soft)] mt-2">{q.error}</p>}
          {q?.data && (
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[12px]" data-testid="deploy-quote">
              <dt className="text-[var(--text-tertiary)]">Upload</dt><dd className="font-mono text-[var(--text-secondary)]">{q.data.transactions} transactions</dd>
              {!isUpgrade && <><dt className="text-[var(--text-tertiary)]">Locked as rent</dt><dd className="font-mono text-[var(--text-secondary)]">{formatSol(q.data.lamports.programAccountRent + q.data.lamports.programDataRent)} SOL (recoverable by closing the program)</dd></>}
              <dt className="text-[var(--text-tertiary)]">Network fees</dt><dd className="font-mono text-[var(--text-secondary)]">{formatSol(q.data.lamports.fees)} SOL</dd>
              <dt className="text-[var(--text-tertiary)]">Wallet needs</dt><dd className="font-mono text-[var(--text-primary)]">{formatSol(needed ?? 0)} SOL</dd>
            </dl>
          )}
          <div className="mt-3">
            <PriorityFeePicker cluster={cluster} onChange={onPriority} transactions={q?.data?.transactions} disabled={running} />
          </div>
          {short && <p role="alert" className="text-[12px] text-[var(--accent-warn)] mt-2">Your wallet has less than that. Use “Get test SOL” or faucet.solana.com.</p>}
          <p className="text-[10.5px] text-[var(--text-tertiary)] mt-2">A program account alone is {PROGRAM_ACCOUNT_BYTES} bytes; the rest is its data account. Figures use live rent from the network.</p>
        </Card>

        <div className="flex items-center gap-3 flex-wrap">
          <button className={primary} onClick={() => void run()} disabled={running || blockers.length > 0} data-testid="deploy-button">
            {running ? <Loader2 size={14} className="animate-spin" /> : <Rocket size={14} />}
            {isUpgrade ? "Upgrade program" : "Deploy program"} to {cluster}
          </button>
          {running && <button className={btn} onClick={() => abort.current?.abort()}>Cancel</button>}
          {!running && blockers.length > 0 && <span className="text-[11.5px] text-[var(--text-tertiary)]">{blockers[0]}</span>}
        </div>

        {(steps.length > 0 || running) && (
          <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4" aria-live="polite" data-testid="deploy-steps">
            <ul className="space-y-1.5">
              {steps.filter((s) => s.id !== "error").map((s) => (
                <li key={s.id} className="flex items-start gap-2 text-[12.5px]">
                  {s.status === "done" ? <Check size={14} className="text-[var(--accent-sol)] mt-0.5 shrink-0" /> : s.status === "active" ? <Loader2 size={14} className="animate-spin text-[var(--text-secondary)] mt-0.5 shrink-0" /> : <AlertTriangle size={14} className="text-[var(--danger-soft)] mt-0.5 shrink-0" />}
                  <span className="text-[var(--text-primary)]">{s.label}
                    {s.signature && <> <a className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)] inline-flex items-center gap-0.5" href={`https://explorer.solana.com/tx/${s.signature}?cluster=${cluster}`} target="_blank" rel="noreferrer noopener">tx <ExternalLink size={10} /></a></>}
                  </span>
                </li>
              ))}
            </ul>
            {progress && progress.total > 0 && (steps.find((s) => s.id === "write")?.status === "active") && (
              <div className="mt-3" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
                <div className="h-1.5 rounded-full bg-[var(--bg-raised)] overflow-hidden"><div className="h-full bg-[var(--accent-avax)] transition-all" style={{ width: `${(100 * progress.done) / progress.total}%` }} /></div>
                <p className="text-[11px] text-[var(--text-tertiary)] mt-1">{progress.done} of {progress.total} pieces uploaded</p>
              </div>
            )}
          </section>
        )}

        {failure && (
          <div role="alert" className="rounded-xl border border-[var(--accent-critical)]/40 bg-[var(--accent-critical)]/5 p-4 text-[12.5px]" data-testid="deploy-failure">
            <p className="text-[var(--danger-soft)]">{failure.message}</p>
            {failure.buffer && (
              <div className="mt-3 space-y-2">
                <p className="text-[var(--text-secondary)]">Your upload is saved on the network in buffer <span className="font-mono break-all">{failure.buffer}</span>. Resume to finish it, or close it to get its SOL back.</p>
                <div className="flex gap-2">
                  <button className={btn} onClick={() => void run(failure.buffer)} disabled={running}>Resume</button>
                  <button className={btn} onClick={() => void closeBuffer()} disabled={running}>Close buffer and refund</button>
                </div>
              </div>
            )}
          </div>
        )}

        {done && (
          <div className="rounded-xl border border-[var(--accent-sol)]/40 bg-[var(--accent-sol)]/5 p-4 text-[12.5px] space-y-1.5" data-testid="deploy-done">
            <p className="text-[var(--text-primary)] font-semibold">{done.mode === "upgrade" ? "Program upgraded" : "Program deployed"} on {cluster}.</p>
            <p className="text-[var(--text-secondary)] break-all">Program ID <span className="font-mono">{done.programId}</span></p>
            <p className="flex gap-3">
              <a className="underline inline-flex items-center gap-1" href={`https://explorer.solana.com/address/${done.programId}?cluster=${cluster}`} target="_blank" rel="noreferrer noopener">Open in Explorer <ExternalLink size={11} /></a>
            </p>
            <p className="text-[var(--text-tertiary)]">Use <span className="font-mono">client/</span> from the exported project to call it, and run <span className="font-mono">anchor idl init</span> if you want the IDL stored on chain.</p>
          </div>
        )}
        {note && <p className="text-[12px] text-[var(--text-secondary)]" data-testid="deploy-note">{note}</p>}
      </div>
    </div>
  );
}
