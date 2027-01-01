"use client";

import { AdSlot } from "@/components/ads/AdSlot";
import { useMemo, useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import type { AnchorResult } from "@/lib/solana/anchor-compiler";
import { generateSolanaTests } from "@/lib/solana/testgen";
import { anchorProjectZip } from "@/lib/solana/anchor-project";
import { downloadBlob } from "@/lib/export-project";
import { validateProgramBinary } from "@/lib/solana/deploy";
import { MAX_PROGRAM_BYTES, programCost, rentFor, sizeTips, sol } from "@/lib/solana/costs";
import { Monitor } from "../tools/Monitor";
import { SolanaAuthority } from "./SolanaAuthority";
import { SolanaVerifyBuild } from "./SolanaVerifyBuild";
import { SolanaToken } from "./SolanaToken";
import { SolanaNft } from "./SolanaNft";
import { SolanaMultisend } from "./SolanaMultisend";
import { SolanaDapp, SolanaGithub } from "./SolanaShip";
import { Box, FilePreview, Note, Row, SubTabs, btnCls, label } from "../tools/parts";

type Id = "nft" | "send" | "tests" | "size" | "authority" | "verify" | "monitor" | "token" | "dapp" | "github";
const TABS: { id: Id; label: string }[] = [
  { id: "tests", label: "Tests" },
  { id: "size", label: "Size and cost" },
  { id: "authority", label: "Authority" },
  { id: "verify", label: "Verify build" },
  { id: "monitor", label: "Monitor" },
  { id: "token", label: "Token launcher" },
  { id: "nft", label: "NFT" },
  { id: "send", label: "Send tokens" },
  { id: "dapp", label: "dApp front end" },
  { id: "github", label: "GitHub" },
];

function Tests({ result }: { result: AnchorResult }) {
  const tests = useMemo(() => (result.idl ? generateSolanaTests(result.idl, result.programName) : null), [result]);
  if (!tests) return <Note tone="warn" testid="sol-tests-blocked">Fix the errors on the canvas first. Tests are generated from the program&apos;s IDL.</Note>;
  return (
    <div className="space-y-4 max-w-3xl" data-testid="sol-tests">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        An Anchor test suite (TypeScript, mocha and chai) for <span className="font-mono text-[var(--text-primary)]">{result.programName}</span>. It runs each instruction in order on the local validator that <span className="font-mono">anchor test</span> starts.
      </p>
      <Box testid="sol-tests-covers">
        <div className="text-[12px] text-[var(--text-primary)] mb-1">{tests.count} tests</div>
        <ul className="text-[11.5px] text-[var(--text-secondary)] list-disc pl-4 space-y-0.5">
          {tests.covers.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </Box>
      <FilePreview files={tests.files} testid="sol-tests-files" />
      <Note>The first signer is your provider wallet; any other signer is a new keypair funded with 1 SOL. Argument values are placeholders, so edit them where your program has rules about them, and add assertions on the accounts after each call.</Note>
      <button className={btnCls} data-testid="sol-tests-download" onClick={async () => downloadBlob(await anchorProjectZip(result), `${result.programName}.zip`)}>
        <Download size={12} /> Download the project with tests
      </button>
    </div>
  );
}

function Size({ result }: { result: AnchorResult }) {
  const input = useRef<HTMLInputElement>(null);
  const [bytes, setBytes] = useState<number | null>(null);
  const [file, setFile] = useState("");
  const [err, setErr] = useState("");
  const [headroom, setHeadroom] = useState(false);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const buf = new Uint8Array(await f.arrayBuffer());
    const bad = validateProgramBinary(buf);
    if (bad) {
      setErr(bad);
      setBytes(null);
      return;
    }
    setErr("");
    setFile(f.name);
    setBytes(buf.length);
  };

  const cost = bytes !== null ? programCost(bytes, headroom) : null;
  const accounts = Object.entries(result.accountSizes);
  const tips = sizeTips(bytes, result.accountSizes);

  return (
    <div className="space-y-4 max-w-3xl" data-testid="sol-size">
      <div>
        <div className={label}>Compiled program</div>
        <div className="flex items-center gap-2 flex-wrap">
          <button className={btnCls} onClick={() => input.current?.click()} data-testid="sol-size-pick">
            <Upload size={13} /> Choose .so
          </button>
          <input ref={input} type="file" accept=".so" className="hidden" data-testid="sol-size-file" onChange={(e) => void onFile(e.target.files?.[0])} />
          {file && <span className="text-[11.5px] font-mono text-[var(--text-secondary)]">{file}</span>}
        </div>
        <p className="text-[11px] text-[var(--text-tertiary)] mt-1.5">From <span className="font-mono">target/deploy/{result.programName}.so</span> after <span className="font-mono">anchor build</span>. It stays in your browser.</p>
        {err && <div className="mt-1.5"><Note tone="error" testid="sol-size-error">{err}</Note></div>}
      </div>

      {cost && (
        <div className="space-y-2" data-testid="sol-size-result">
          <Box>
            <Row k="Program size" testid="sol-size-bytes">{cost.programBytes.toLocaleString()} bytes ({((cost.programBytes / MAX_PROGRAM_BYTES) * 100).toFixed(1)}% of the 10 MiB limit)</Row>
            <Row k="Program data rent" testid="sol-size-data">{sol(cost.programDataRent)} SOL</Row>
            <Row k="Program account rent">{sol(cost.programAccountRent)} SOL</Row>
            <Row k="Locked after deploy" testid="sol-size-locked">{sol(cost.locked)} SOL (returned if you close the program)</Row>
            <Row k="Needed at peak" testid="sol-size-peak">{sol(cost.peak)} SOL (the upload buffer exists alongside the program, then is refunded)</Row>
            <Row k="Transactions">{cost.transactions} (about {sol(cost.fees, 5)} SOL in fees)</Row>
          </Box>
          <label className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
            <input type="checkbox" checked={headroom} onChange={(e) => setHeadroom(e.target.checked)} data-testid="sol-size-headroom" />
            Reserve double the space so later versions can grow
          </label>
          {cost.overLimit && <Note tone="warn">That reserve goes over the 10 MiB limit.</Note>}
        </div>
      )}

      <div>
        <div className={label}>Account rent</div>
        {accounts.length === 0 ? (
          <Note>No account sizes yet. Account types with fixed or max-length fields show here.</Note>
        ) : (
          <Box testid="sol-size-accounts">
            {accounts.map(([n, s]) => (
              <Row key={n} k={n}>
                {s} bytes · {sol(rentFor(s), 6)} SOL each
              </Row>
            ))}
          </Box>
        )}
        <p className="text-[11px] text-[var(--text-tertiary)] mt-1.5">Whoever pays to create the account locks this rent; it comes back when the account is closed.</p>
      </div>

      {tips.length > 0 && (
        <ul className="space-y-1" data-testid="sol-size-tips">
          {tips.map((t) => (
            <li key={t.text}><Note tone={t.tone === "warn" ? "warn" : "info"}>{t.text}</Note></li>
          ))}
        </ul>
      )}

      <div>
        <div className={label}>Compute units</div>
        <Note>
          Compute usage depends on real execution, so it can&apos;t be predicted from the diagram. Run a transaction on devnet, then paste its signature into Inspect, Transaction to see the units it consumed. Each transaction gets 200,000 units per instruction by default, up to 1,400,000.
        </Note>
      </div>
    </div>
  );
}

export function SolanaTools({ result }: { result: AnchorResult }) {
  const [tab, setTab] = useState<Id>("tests");
  return (
    <div className="h-full overflow-y-auto thin-scroll px-4 sm:px-6 py-5">
      <div className="space-y-4" data-testid="sol-tools">
        <SubTabs tabs={TABS} value={tab} onChange={setTab} />
        {tab === "tests" && <Tests result={result} />}
        {tab === "size" && <Size result={result} />}
        {tab === "authority" && <SolanaAuthority result={result} />}
        {tab === "verify" && <SolanaVerifyBuild result={result} />}
        {tab === "monitor" && <Monitor family="solana" defaultTarget={result.programId} />}
        {tab === "token" && <SolanaToken />}
        {tab === "nft" && <SolanaNft />}
        {tab === "send" && <SolanaMultisend />}
        {tab === "dapp" && <SolanaDapp result={result} />}
        {tab === "github" && <SolanaGithub result={result} />}
        {["tests", "size", "dapp", "github"].includes(tab) && <AdSlot placement="after-action" afterAction />}
      </div>
    </div>
  );
}
