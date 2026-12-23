"use client";

import type { SolSimulation } from "@/lib/solana/deploy";
import { Box, Note, Row } from "@/components/tools/parts";
import { sol } from "@/lib/solana/costs";

/** What a dry run says: pass or fail, compute units, the base fee and the program's own log lines. */
export function SimResult({ sim }: { sim: SolSimulation | "unavailable" }) {
  if (sim === "unavailable") return <Note tone="warn" testid="sim-unavailable">This RPC can&apos;t simulate transactions, so there is no preview. You can still send it.</Note>;
  return (
    <div className="space-y-2" data-testid="sim-result" data-ok={sim.ok ? "1" : "0"}>
      {sim.ok ? <Note tone="ok" testid="sim-ok">Simulation succeeded. Nothing was signed or sent.</Note> : <Note tone="error" testid="sim-fail">{sim.reason}</Note>}
      <Box>
        {sim.unitsConsumed !== undefined && <Row k="Compute units">{sim.unitsConsumed.toLocaleString()}</Row>}
        <Row k="Network fee">about {sol(sim.feeLamports)} SOL (before any priority fee)</Row>
        {sim.logs.length > 0 && (
          <details className="mt-1">
            <summary className="text-[11px] text-[var(--text-tertiary)] cursor-pointer">Program logs ({sim.logs.length})</summary>
            <pre className="mt-1 text-[10.5px] font-mono text-[var(--text-secondary)] whitespace-pre-wrap break-all max-h-48 overflow-y-auto thin-scroll" data-testid="sim-logs">{sim.logs.join("\n")}</pre>
          </details>
        )}
      </Box>
    </div>
  );
}
