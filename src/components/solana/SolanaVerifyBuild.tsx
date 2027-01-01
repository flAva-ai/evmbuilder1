"use client";

import { useRef, useState } from "react";
import { Copy, ShieldCheck } from "lucide-react";
import type { AnchorResult } from "@/lib/solana/anchor-compiler";
import type { DeployCluster } from "@/lib/solana/deploy";
import { buildVerifyPlan, type BinaryComparison, type VerifyNetwork } from "@/lib/solana/verify-build";
import { Box, Busy, Note, Row, btnCls, inputCls, label, primaryBtn } from "../tools/parts";

const loadWeb3 = () => import("@solana/web3.js");
const loadDeploy = () => import("@/lib/solana/deploy");
const loadVerify = () => import("@/lib/solana/verify-build");

function Compare({ result }: { result: AnchorResult }) {
  const input = useRef<HTMLInputElement>(null);
  const [network, setNetwork] = useState<VerifyNetwork>("devnet");
  const [programId, setProgramId] = useState(result.programId);
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [out, setOut] = useState<{ cmp: BinaryComparison; authority: string | null } | null>(null);

  async function pick(f: File | undefined) {
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    const bad = (await loadDeploy()).validateProgramBinary(bytes);
    setOut(null);
    if (bad) { setErr(bad); setFile(null); return; }
    setErr("");
    setFile({ name: f.name, bytes });
  }

  async function run() {
    setErr("");
    setOut(null);
    if (!file) return setErr("Choose the .so file first.");
    setBusy(true);
    try {
      const [web3, dep, ver] = await Promise.all([loadWeb3(), loadDeploy(), loadVerify()]);
      let key;
      try { key = new web3.PublicKey(programId.trim()); } catch { throw new Error("Enter the program ID (a base58 address)."); }
      const r = await ver.readOnchainProgram(dep.proxyConnection(network as DeployCluster), key);
      if (!r.ok) throw new Error(r.reason);
      setOut({ cmp: await ver.compareBinary(file.bytes, r.program), authority: r.program.authority });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't compare.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3" data-testid="verify-compare">
      <div className={label}>1. Does the chain hold the file you built?</div>
      <div className="grid sm:grid-cols-3 gap-3">
        <select className={inputCls + " w-full flex-none"} value={network} onChange={(e) => { setNetwork(e.target.value as VerifyNetwork); setOut(null); }} data-testid="verify-network" aria-label="Network">
          <option value="devnet">Devnet</option>
          <option value="testnet">Testnet</option>
          <option value="mainnet">Mainnet</option>
        </select>
        <input className={inputCls + " sm:col-span-2"} value={programId} onChange={(e) => { setProgramId(e.target.value); setOut(null); }} aria-label="Program ID" data-testid="verify-program" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className={btnCls} onClick={() => input.current?.click()} data-testid="verify-pick">{file ? file.name : "Choose the .so file"}</button>
        <input ref={input} type="file" accept=".so" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} data-testid="verify-file" />
        <button className={primaryBtn} disabled={busy || !file} onClick={() => void run()} data-testid="verify-run"><ShieldCheck size={13} /> Compare with the chain</button>
        {busy && <Busy>Reading the program…</Busy>}
      </div>
      {err && <Note tone="error" testid="verify-error">{err}</Note>}
      {out && (
        <Box testid="verify-result">
          {out.cmp.match ? (
            <Note tone="ok" testid="verify-match">Match. The code on chain is byte-for-byte the file you chose.</Note>
          ) : (
            <Note tone="error" testid="verify-mismatch">No match. The code on chain is different from that file.</Note>
          )}
          <Row k="Your file">{out.cmp.localHash}</Row>
          <Row k="On chain">{out.cmp.onchainHash}</Row>
          <Row k="Sizes">{out.cmp.localSize.toLocaleString()} bytes here, {out.cmp.onchainSize.toLocaleString()} on chain</Row>
          <Row k="Authority">{out.authority ?? "None (immutable)"}</Row>
        </Box>
      )}
      <Note>
        This proves what is deployed, not where it came from. A hash that matches your own build only helps others if they can rebuild the same file from your source. That is what the steps below are for.
      </Note>
    </div>
  );
}

function Commands({ result }: { result: AnchorResult }) {
  const [v, setV] = useState({ network: "mainnet" as VerifyNetwork, repoUrl: "", commit: "", libraryName: result.programName, mountPath: "", uploader: "", programId: result.programId });
  const [copied, setCopied] = useState("");
  const plan = buildVerifyPlan(v);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(text); setTimeout(() => setCopied(""), 1200); } catch { /* clipboard not available */ }
  };
  return (
    <div className="space-y-3" data-testid="verify-commands">
      <div className={label}>2. Publish a verified build (explorers then show where the code came from)</div>
      <div className="grid sm:grid-cols-2 gap-3">
        <input className={inputCls} placeholder="https://github.com/you/your-repo (public)" value={v.repoUrl} onChange={set("repoUrl")} aria-label="Repository" data-testid="verify-repo" />
        <select className={inputCls + " flex-none"} value={v.network} onChange={set("network")} aria-label="Network for commands" data-testid="verify-cmd-network">
          <option value="mainnet">Mainnet</option>
          <option value="devnet">Devnet</option>
          <option value="testnet">Testnet</option>
        </select>
        <input className={inputCls} placeholder="Commit (optional)" value={v.commit} onChange={set("commit")} aria-label="Commit" data-testid="verify-commit" />
        <input className={inputCls} placeholder="Library name (Cargo.toml)" value={v.libraryName} onChange={set("libraryName")} aria-label="Library name" data-testid="verify-lib" />
        <input className={inputCls} placeholder="Mount path, e.g. programs/my_program (optional)" value={v.mountPath} onChange={set("mountPath")} aria-label="Mount path" />
        <input className={inputCls} placeholder="Upgrade authority wallet (for the remote job)" value={v.uploader} onChange={set("uploader")} aria-label="Uploader" />
      </div>
      {!plan.ok ? (
        v.repoUrl.trim() === "" ? <Note>Enter your public GitHub repository to get the commands.</Note> : <ul>{plan.errors.map((e) => <li key={e}><Note tone="error" testid="verify-plan-error">{e}</Note></li>)}</ul>
      ) : (
        <ol className="space-y-2" data-testid="verify-steps">
          {plan.steps.map((s, i) => (
            <li key={s.title} className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3 py-2">
              <div className="text-[11.5px] text-[var(--text-primary)]">{i + 1}. {s.title}</div>
              <div className="flex items-start gap-2 mt-1">
                <code className="flex-1 text-[11px] font-mono text-[var(--text-secondary)] break-all">{s.command}</code>
                {!s.command.startsWith("(") && <button className={btnCls} onClick={() => void copy(s.command)} aria-label={`Copy step ${i + 1}`}><Copy size={11} /> {copied === s.command ? "Copied" : "Copy"}</button>}
              </div>
              {s.note && <p className="text-[10.5px] text-[var(--text-tertiary)] mt-1">{s.note}</p>}
            </li>
          ))}
        </ol>
      )}
      <Note tone="warn">Verified builds need Docker and a public repository. Flava&apos;s &quot;Build it for me&quot; cloud build is not reproducible, so a program built that way can&apos;t be verified; build with the steps above instead. Flava can&apos;t run these for you.</Note>
    </div>
  );
}

export function SolanaVerifyBuild({ result }: { result: AnchorResult }) {
  return (
    <div className="space-y-6 max-w-3xl" data-testid="sol-verify">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        Anyone can read a program&apos;s bytes on chain, but nobody can read its source. A <b>verified build</b> lets explorers show that the deployed program was built from a public repository. Check what is on chain, then publish the proof.
      </p>
      <Compare result={result} />
      <Commands result={result} />
    </div>
  );
}
