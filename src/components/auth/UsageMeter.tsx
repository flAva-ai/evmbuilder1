"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useUsageStore } from "@/lib/usage-store";
import { RedeemCode } from "./RedeemCode";

/** This month's use against the plan, one thin bar per feature that has a limit. */
export function UsageMeter() {
  const summary = useUsageStore((s) => s.summary);
  const refresh = useUsageStore((s) => s.refresh);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  if (!summary) return null;
  const rows = summary.features.filter((f) => f.limit !== null || f.used > 0);
  return (
    <div data-testid="usage-meter" className="mt-2.5 pt-2.5 border-t border-[var(--border-hairline)]">
      <div className="flex items-center gap-2 text-[11px]">
        <span className="text-[var(--text-secondary)]">Usage this month</span>
        <span className="ml-auto rounded px-1.5 py-px text-[10px] font-medium uppercase tracking-wide border border-[var(--border-hairline)] text-[var(--text-primary)]">{summary.plan}</span>
      </div>
      <ul className="mt-1.5 space-y-1.5">
        {rows.map((f) => {
          const pct = f.limit ? Math.min(100, Math.round((f.used / f.limit) * 100)) : 0;
          return (
            <li key={f.feature} className="text-[11px]">
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>{f.label}</span>
                <span className="font-mono text-[var(--text-primary)]">{f.limit === null ? f.used : `${f.used} / ${f.limit}`}</span>
              </div>
              {f.limit !== null && (
                <div className="mt-0.5 h-1 rounded bg-[var(--bg-base)] overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={f.label}>
                  <div className={`h-full ${pct >= 90 ? "bg-red-400" : "bg-[var(--accent-signal)]"}`} style={{ width: `${pct}%` }} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-1.5 text-[10.5px] text-[var(--text-tertiary)]">
        Resets {new Date(summary.resetsAt).toLocaleDateString()}.{" "}
        <Link href="/pricing" className="underline hover:text-[var(--text-primary)]" data-testid="usage-plans-link">
          {summary.plan === "free" ? "See plans" : "Manage plan"}
        </Link>
      </p>
      <RedeemCode compact onRedeemed={() => void refresh()} />
    </div>
  );
}
