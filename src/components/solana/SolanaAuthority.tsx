"use client";

import { useState } from "react";
import { ExternalLink, FlaskConical, ShieldAlert, Wallet } from "lucide-react";
import type { AnchorResult } from "@/lib/solana/anchor-compiler";
import { connectSolana, detectSolanaWallet, signTransactionsWithWallet, type DetectedSolanaWallet } from "@/lib/solana-wallet";
import type { DeployCluster } from "@/lib/solana/deploy";
import type { ProgramStatus } from "@/lib/solana/authority";
import { isValidKey } from "@/lib/solana/authority";
import { sol } from "@/lib/solana/costs";
import { SimResult } from "./SimResult";
import type { SolSimulation } from "@/lib/solana/deploy";
import { Box, Busy, Note, Row, btnCls, inputCls, label, primaryBtn } from "../tools/parts";

type Cluster = "devnet" | "testnet" | "mainnet";
const loadWeb3 = () => import("@solana/web3.js");
const loadDeploy = () => import("@/lib/solana/deploy");
const loadAuth = () => import("@/lib/solana/authority");
const loadLoader = () => import("@/lib/solana/loader-v3");

const explorer = (a: string, c: Cluster, kind: "address" | "tx" = "address") => `https://explorer.solana.com/${kind}/${a}${c === "mainnet" ? "" : `?cluster=${c}`}`;

export function SolanaAuthority({ result }: { result: AnchorResult }) {
  const [cluster, setCluster] = useState<Cluster>("devnet");
  const [programId, setProgramId] = useState(result.programId);
  const [status, setStatus] = useState<ProgramStatus | null>(null);
  const [wallet, setWallet] = useState<{ w: DetectedSolanaWallet; address: string } | null>(null);
  const [newAuth, setNewAuth] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{ text: string; sig: string } | null>(null);
  const [sim, setSim] = useState<SolSimulation | "unavailable" | null>(null);

  const isAuthority = !!wallet && !!status?.authority && wallet.address === status.authority;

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

  async function read(keep = false) {
    setErr("");
    if (!keep) setDone(null);
    try {
      if (!isValidKey(programId)) throw new Error("Enter the program ID (a base58 address).");
      setBusy("Reading the program…");
      const [web3, lib, auth] = await Promise.all([loadWeb3(), loadDeploy(), loadAuth()]);
      const r = await auth.readProgramStatus(lib.proxyConnection(cluster as DeployCluster), new web3.PublicKey(programId.trim()));
      if (!r.ok) {
        setStatus(null);
        throw new Error(r.reason);
      }
      setStatus(r.status);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't read the program.");
    } finally {
      setBusy("");
    }
  }

  async function act(kind: "transfer" | "immutable" | "close", dry = false) {
    setErr("");
    setDone(null);
    setSim(null);
    try {
      if (!wallet || !status) throw new Error("Connect your wallet and read the program first.");
      if (!isAuthority) throw new Error("Only the current upgrade authority can do this. Connect that wallet.");
      const word = dry ? "" : kind === "transfer" ? "TRANSFER" : kind === "immutable" ? "IMMUTABLE" : "CLOSE";
      if (!dry && typed.trim() !== word) throw new Error(`Type ${word} to confirm.`);
      if (kind === "transfer" && !isValidKey(newAuth)) throw new Error("Enter the new authority address (a base58 address).");
      if (kind === "transfer" && newAuth.trim() === wallet.address) throw new Error("That is already the authority.");
      setBusy(dry ? "Simulating…" : "Confirm in your wallet…");
      const [web3, lib, loader] = await Promise.all([loadWeb3(), loadDeploy(), loadLoader()]);
      const me = new web3.PublicKey(wallet.address);
      const pid = new web3.PublicKey(status.programId);
      const ix =
        kind === "transfer" ? loader.setUpgradeAuthorityInstruction(pid, me, new web3.PublicKey(newAuth.trim())) : kind === "immutable" ? loader.setUpgradeAuthorityInstruction(pid, me, null) : loader.closeProgramInstruction(pid, me, me);
      const conn = lib.proxyConnection(cluster as DeployCluster);
      if (dry) {
        setSim((await lib.simulateInstructions(conn, me, [ix])) ?? "unavailable");
        return;
      }
      const sig = await lib.sendInstructions(conn, { publicKey: me, signAll: (txs) => signTransactionsWithWallet(wallet.w, txs) }, [ix]);
      setTyped("");
      setDone({ text: kind === "transfer" ? "Upgrade authority transferred." : kind === "immutable" ? "The program is now immutable. It can never be upgraded again." : "Program closed. Its rent was returned to your wallet.", sig });
      if (kind === "close") setStatus(null);
      else await read(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message.split("\n")[0] : "Something went wrong.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-5 max-w-3xl" data-testid="sol-authority">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        Whoever holds a program&apos;s upgrade authority can replace its code, so it controls every user of the program. See who holds it, move it to a multisig before you launch, or lock the program for good.
      </p>

      <div className="grid sm:grid-cols-3 gap-3">
        <div>
          <div className={label}>Network</div>
          <select className={inputCls + " w-full flex-none"} value={cluster} onChange={(e) => { setCluster(e.target.value as Cluster); setStatus(null); }} data-testid="auth-cluster">
            <option value="devnet">Devnet</option>
            <option value="testnet">Testnet</option>
            <option value="mainnet">Mainnet (real funds)</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <div className={label}>Program ID</div>
          <div className="flex gap-2">
            <input className={inputCls} value={programId} onChange={(e) => setProgramId(e.target.value)} data-testid="auth-program" />
            <button className={btnCls} disabled={!!busy} onClick={() => void read()} data-testid="auth-read">Read</button>
          </div>
        </div>
      </div>

      {status && (
        <Box testid="auth-status">
          <Row k="Upgrade authority" testid="auth-current">{status.authority ?? "None. This program is immutable."}</Row>
          <Row k="Code size">{status.size.toLocaleString()} bytes</Row>
          <Row k="Last deployed">slot {status.lastDeploySlot.toLocaleString()}</Row>
          <Row k="Rent held">{sol(status.rent)} SOL</Row>
          <a className={btnCls + " mt-2 w-fit"} href={explorer(status.programId, cluster)} target="_blank" rel="noreferrer noopener">
            <ExternalLink size={12} /> Explorer
          </a>
        </Box>
      )}
      {status && !status.authority && <Note tone="ok">Nobody can change this program. That is final.</Note>}

      {status?.authority && (
        <>
          {!wallet ? (
            <div className="flex items-center gap-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 py-3">
              <Wallet size={15} className="text-[var(--text-tertiary)] shrink-0" />
              <p className="text-[12px] text-[var(--text-secondary)] flex-1">Connect the wallet that holds the upgrade authority.</p>
              <button className={primaryBtn} onClick={() => void connect()} data-testid="auth-connect">Connect</button>
            </div>
          ) : !isAuthority ? (
            <Note tone="warn" testid="auth-notauth">The connected wallet ({wallet.address.slice(0, 6)}…) isn&apos;t the upgrade authority, so you can look but not change anything.</Note>
          ) : null}

          {isAuthority && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className={label}>Hand over to a multisig (recommended before mainnet)</div>
                <input className={inputCls + " w-full"} value={newAuth} onChange={(e) => setNewAuth(e.target.value)} placeholder="Squads vault address, or any wallet" data-testid="auth-new" />
                <Note>
                  With Squads: create a multisig at app.squads.so, open its settings and copy the <b>vault</b> address (not the multisig address), and paste it here. From then on upgrades are proposed and approved by the members. Check the address twice: the new authority doesn&apos;t sign, so a wrong address can&apos;t be undone.
                </Note>
              </div>
              <div>
                <div className={label}>Type to confirm</div>
                <input className={inputCls + " w-full"} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="TRANSFER, IMMUTABLE or CLOSE" data-testid="auth-typed" />
              </div>
              <div className="flex flex-wrap gap-2">
                <button className={primaryBtn} disabled={!!busy} onClick={() => void act("transfer")} data-testid="auth-transfer">Transfer authority</button>
                <button className={btnCls} disabled={!!busy} onClick={() => void act("immutable")} data-testid="auth-immutable">
                  <ShieldAlert size={12} /> Make immutable
                </button>
                <button className={btnCls} disabled={!!busy} onClick={() => void act("close")} data-testid="auth-close">Close program</button>
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                <span className="text-[11px] text-[var(--text-tertiary)]">Dry run, nothing is sent:</span>
                {(["transfer", "immutable", "close"] as const).map((k) => (
                  <button key={k} className={btnCls} disabled={!!busy} onClick={() => void act(k, true)} data-testid={`auth-sim-${k}`}>
                    <FlaskConical size={12} /> Simulate {k}
                  </button>
                ))}
              </div>
              {sim && <SimResult sim={sim} />}
              <Note tone="warn">
                Immutable means the code can never be fixed, even if it has a bug. Closing a program deletes it and returns its rent to you; the program ID can never be used again.
              </Note>
            </div>
          )}
        </>
      )}

      {busy && <Busy>{busy}</Busy>}
      {err && <Note tone="error" testid="auth-error">{err}</Note>}
      {done && (
        <Box testid="auth-done">
          <Note tone="ok">{done.text}</Note>
          <a className="text-[11px] font-mono text-[var(--text-tertiary)] hover:underline break-all" href={explorer(done.sig, cluster, "tx")} target="_blank" rel="noreferrer noopener">{done.sig.slice(0, 12)}…</a>
        </Box>
      )}
    </div>
  );
}
