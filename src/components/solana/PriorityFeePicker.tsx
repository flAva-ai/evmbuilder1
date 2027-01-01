"use client";

import { useEffect, useState } from "react";
import { fetchPriorityFees, formatSol, type Cluster, type PriorityFeeResponse } from "@/lib/solana-api";
import { MAX_PRIORITY_MICRO_LAMPORTS, DEFAULT_UNIT_LIMIT, parsePriority, priorityLamports } from "@/lib/solana/priority";
import { Note, inputCls, label } from "../tools/parts";

type Level = "none" | "low" | "medium" | "high" | "veryHigh" | "custom";

/**
 * Chooses a priority fee (micro-lamports per compute unit). Reports the number through onChange
 * (0 = none) and `null` while the custom box holds something invalid.
 */
export function PriorityFeePicker({ cluster, onChange, transactions, unitsPerTx = DEFAULT_UNIT_LIMIT, disabled }: { cluster: Cluster; onChange: (micro: number | null) => void; transactions?: number; unitsPerTx?: number; disabled?: boolean }) {
  const [level, setLevel] = useState<Level>("none");
  const [custom, setCustom] = useState("");
  const [loaded, setFees] = useState<PriorityFeeResponse | null>(null);
  // Never use fees fetched for another network while the new ones load.
  const fees = loaded?.cluster === cluster ? loaded : null;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    fetchPriorityFees(cluster)
      .then((f) => live && (setFailed(false), setFees(f)))
      .catch(() => live && (setFees(null), setFailed(true)));
    return () => {
      live = false;
    };
  }, [cluster]);

  const parsed = level === "custom" ? parsePriority(custom) : null;
  const micro = level === "none" ? 0 : level === "custom" ? (parsed?.ok ? parsed.value : null) : (fees?.levels[level] ?? null);

  useEffect(() => {
    onChange(micro);
  }, [micro, onChange]);

  const options: { id: Level; text: string }[] = [
    { id: "none", text: "None" },
    { id: "low", text: fees ? `Low (${fees.levels.low.toLocaleString()})` : "Low" },
    { id: "medium", text: fees ? `Medium (${fees.levels.medium.toLocaleString()})` : "Medium" },
    { id: "high", text: fees ? `High (${fees.levels.high.toLocaleString()})` : "High" },
    { id: "veryHigh", text: fees ? `Very high (${fees.levels.veryHigh.toLocaleString()})` : "Very high" },
    { id: "custom", text: "Custom" },
  ];
  const per = micro ? priorityLamports(micro, unitsPerTx) : 0;

  return (
    <div className="space-y-1.5" data-testid="priority-fee">
      <div className={label}>Priority fee (optional)</div>
      <div className="flex flex-wrap gap-2 items-center">
        <select className={inputCls + " flex-none w-auto"} value={level} disabled={disabled} onChange={(e) => setLevel(e.target.value as Level)} data-testid="priority-level" aria-label="Priority fee level">
          {options.map((o) => (
            <option key={o.id} value={o.id} disabled={o.id !== "none" && o.id !== "custom" && !fees}>
              {o.text}
            </option>
          ))}
        </select>
        {level === "custom" && (
          <input className={inputCls + " flex-none w-44"} value={custom} disabled={disabled} onChange={(e) => setCustom(e.target.value)} placeholder="micro-lamports per unit" inputMode="numeric" data-testid="priority-custom" aria-label="Custom priority fee" />
        )}
      </div>
      {parsed && !parsed.ok && <Note tone="error" testid="priority-error">{parsed.error}</Note>}
      {micro ? (
        <Note testid="priority-cost">
          About {formatSol(per)} SOL extra per transaction{transactions ? `, up to about ${formatSol(per * transactions)} SOL for the ${transactions} transactions of this deploy` : ""}. Paid on top of the base fee; it only helps a transaction land sooner when the network is busy.
        </Note>
      ) : (
        <Note testid="priority-none">No priority fee. Fine on devnet and testnet; on a busy mainnet a transaction without one may be slow to land.</Note>
      )}
      {failed && <Note tone="warn">Suggested fees aren&apos;t available right now. You can still enter your own. The most you can set is {MAX_PRIORITY_MICRO_LAMPORTS.toLocaleString()}.</Note>}
    </div>
  );
}
