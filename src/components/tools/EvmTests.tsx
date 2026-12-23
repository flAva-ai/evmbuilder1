"use client";

import { useMemo } from "react";
import { Download, FlaskConical } from "lucide-react";
import { useArtifacts, isCurrent } from "@/lib/evm/artifacts-store";
import { generateEvmTests, type AbiEntry } from "@/lib/evm/testgen";
import { downloadBlob, exportProjectZip } from "@/lib/export-project";
import { Box, Busy, FilePreview, Note, btnCls, label, primaryBtn } from "./parts";

export function EvmTests({ code, contractName }: { code: string; contractName: string }) {
  const art = useArtifacts();
  const ready = isCurrent(art, code, contractName);
  const tests = useMemo(() => (ready && art.data ? generateEvmTests({ abi: art.data.abi as unknown as AbiEntry[], contractName, source: code }) : null), [ready, art.data, contractName, code]);

  return (
    <div className="space-y-4 max-w-3xl" data-testid="evm-tests">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        Starter tests for <span className="font-mono text-[var(--text-primary)]">{contractName}</span> in Hardhat (TypeScript) and Foundry (Solidity): deployment, reads, access control, events and standard token behaviour. They compile your contract once to learn its functions.
      </p>
      <div className="flex items-center gap-2 flex-wrap">
        <button className={primaryBtn} onClick={() => void art.ensure(code, contractName)} disabled={art.status === "loading"} data-testid="tests-generate">
          <FlaskConical size={13} /> {ready ? "Regenerate tests" : "Generate tests"}
        </button>
        {art.status === "loading" && <Busy>Compiling…</Busy>}
      </div>
      {art.status === "error" && <Note tone="error" testid="tests-error">{art.error}</Note>}

      {tests && (
        <div className="space-y-3" data-testid="tests-result">
          <Box>
            <div className="text-[12px] text-[var(--text-primary)]" data-testid="tests-counts">
              {tests.counts.hardhat} Hardhat tests · {tests.counts.foundry} Foundry tests
            </div>
            {tests.detected.length > 0 && <div className="text-[11.5px] text-[var(--text-secondary)] mt-1">Recognised: {tests.detected.join(", ")}.</div>}
          </Box>
          <FilePreview files={tests.files} />
          <div>
            <div className={label}>Run them</div>
            <pre className="text-[11px] font-mono text-[var(--text-secondary)] bg-[var(--bg-void)] border border-[var(--border-hairline)] rounded-lg px-3 py-2">{`npm install\nnpx hardhat test\n\nforge install foundry-rs/forge-std   # once\nforge test`}</pre>
          </div>
          <Note>
            Calls use sample arguments. If the contract refuses them (it needs earlier setup, say), that test is skipped and prints why, instead of failing. Edit the arguments to cover those functions.
          </Note>
          <button
            className={btnCls}
            data-testid="tests-download"
            onClick={async () => downloadBlob(await exportProjectZip({ code, contractName, abi: art.data!.abi as unknown as AbiEntry[] }), `${contractName}.zip`)}
          >
            <Download size={12} /> Download the project with tests
          </button>
        </div>
      )}
    </div>
  );
}
