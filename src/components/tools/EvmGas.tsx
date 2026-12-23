"use client";

import { Gauge } from "lucide-react";
import { useArtifacts, isCurrent } from "@/lib/evm/artifacts-store";
import { Box, Busy, Note, label, primaryBtn } from "./parts";

const MAX_DEPLOYED = 24_576; // EIP-170
const MAX_INIT = 49_152; // EIP-3860

const fmt = (n: number) => n.toLocaleString("en-US");

function Meter({ name, value, max, testid }: { name: string; value: number; max: number; testid: string }) {
  const pct = (value / max) * 100;
  const color = pct >= 100 ? "var(--accent-critical)" : pct >= 85 ? "var(--accent-warn)" : "var(--accent-signal)";
  return (
    <div data-testid={testid}>
      <div className="flex justify-between text-[11.5px] mb-1">
        <span className="text-[var(--text-secondary)]">{name}</span>
        <span className="font-mono text-[var(--text-primary)]">
          {fmt(value)} / {fmt(max)} bytes <span style={{ color }}>({pct.toFixed(1)}%)</span>
        </span>
      </div>
      <div className="h-2 rounded-full bg-[var(--bg-void)] border border-[var(--border-hairline)] overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, background: color }} />
      </div>
    </div>
  );
}

const gasNum = (s: string) => (/^\d+$/.test(s) ? Number(s) : null);

export function EvmGas({ code, contractName }: { code: string; contractName: string }) {
  const art = useArtifacts();
  const ready = isCurrent(art, code, contractName);
  const d = ready ? art.data?.detail : null;
  const me = d?.sizes.find((s) => s.name === contractName);
  const rows = d
    ? Object.entries(d.gas.external)
        .filter(([sig]) => sig !== "")
        .map(([sig, g]) => ({ sig, gas: gasNum(g), raw: g }))
        .sort((a, b) => (b.gas ?? Infinity) - (a.gas ?? Infinity))
    : [];
  const tips: string[] = [];
  if (me) {
    const pct = me.deployed / MAX_DEPLOYED;
    if (pct >= 1) tips.push("Over the 24,576-byte limit: this contract cannot be deployed on Ethereum-compatible chains that enforce EIP-170. Split it into several contracts, move logic into libraries, or shorten revert strings (custom errors are smaller).");
    else if (pct >= 0.85) tips.push("Close to the 24,576-byte limit. Leave room for growth: prefer custom errors over revert strings, remove unused functions, and consider splitting logic into a library.");
    if (me.init > MAX_INIT) tips.push("The init code is over the 49,152-byte limit (EIP-3860), so deployment will fail.");
  }
  if (rows.some((r) => r.gas === null)) tips.push("“Unbounded” means solc could not put an upper limit on that function, usually because it loops over storage or an array that can grow. That is a gas-limit risk as the data grows.");

  return (
    <div className="space-y-4 max-w-3xl" data-testid="evm-gas">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">How big the contract is against the chain limits, and solc&apos;s static gas estimate for each function.</p>
      <div className="flex items-center gap-2">
        <button className={primaryBtn} onClick={() => void art.ensure(code, contractName)} disabled={art.status === "loading"} data-testid="gas-run">
          <Gauge size={13} /> {ready ? "Refresh report" : "Analyse"}
        </button>
        {art.status === "loading" && <Busy>Compiling…</Busy>}
      </div>
      {art.status === "error" && <Note tone="error" testid="gas-error">{art.error}</Note>}

      {d && me && (
        <div className="space-y-4" data-testid="gas-result">
          <Box>
            <div className="space-y-3">
              <Meter name="Deployed contract size" value={me.deployed} max={MAX_DEPLOYED} testid="gas-size" />
              <Meter name="Init code size" value={me.init} max={MAX_INIT} testid="gas-init" />
            </div>
            <p className="mt-2 text-[10.5px] text-[var(--text-tertiary)]">
              Built with the optimizer on (200 runs) for the {d.optimizer.evmVersion} EVM, the same settings as the downloaded project.
            </p>
          </Box>

          {d.gas.creation && (
            <div data-testid="gas-creation">
              <div className={label}>Deployment</div>
              <Box>
                <div className="text-[12px] text-[var(--text-primary)] font-mono">
                  ≈ {gasNum(d.gas.creation.totalCost ?? "") !== null ? fmt(gasNum(d.gas.creation.totalCost ?? "")!) : (d.gas.creation.totalCost ?? "—")} gas
                  <span className="text-[var(--text-tertiary)]"> (plus 21,000 base and calldata)</span>
                </div>
                <div className="text-[11px] text-[var(--text-tertiary)] mt-1">
                  Storing the code costs {d.gas.creation.codeDepositCost ?? "—"} of that (200 gas per byte). Multiply by your chain&apos;s gas price for the fee.
                </div>
              </Box>
            </div>
          )}

          {d.sizes.length > 1 && (
            <div>
              <div className={label}>Every contract in this file</div>
              <Box>
                {d.sizes.map((s) => (
                  <div key={s.name} className="flex justify-between text-[11.5px] py-0.5">
                    <span className="font-mono text-[var(--text-primary)]">{s.name}</span>
                    <span className="font-mono text-[var(--text-secondary)]">{fmt(s.deployed)} B deployed</span>
                  </div>
                ))}
              </Box>
            </div>
          )}

          {rows.length > 0 && (
            <div>
              <div className={label}>Gas per function (static estimate, most expensive first)</div>
              <div className="rounded-lg border border-[var(--border-hairline)] overflow-x-auto" data-testid="gas-table">
                <table className="w-full text-[11.5px]">
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.sig} className="border-b border-[var(--border-hairline)] last:border-0" data-testid="gas-row">
                        <td className="px-3 py-1.5 font-mono text-[var(--text-primary)] break-all">{r.sig}</td>
                        <td className={`px-3 py-1.5 font-mono text-right whitespace-nowrap ${r.gas === null ? "text-[var(--accent-warn)]" : "text-[var(--text-secondary)]"}`}>{r.gas === null ? "unbounded" : fmt(r.gas)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-1.5 text-[10.5px] text-[var(--text-tertiary)]">
                Estimates come from the compiler and ignore storage that is already set, so real gas differs. After deploying, the Interact tab&apos;s Simulate shows the exact gas for your arguments.
              </p>
            </div>
          )}

          {tips.length > 0 && (
            <ul className="space-y-1.5" data-testid="gas-tips">
              {tips.map((t, i) => (
                <li key={i}>
                  <Note tone="warn">{t}</Note>
                </li>
              ))}
            </ul>
          )}
          {tips.length === 0 && <Note tone="ok">Size is comfortably inside the limits and every function has a bounded cost.</Note>}
        </div>
      )}
    </div>
  );
}
