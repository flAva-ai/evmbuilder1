"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { useUsageStore } from "@/lib/usage-store";

/** Shown when a server feature says the monthly allowance is used up. */
export function QuotaNotice() {
  const notice = useUsageStore((s) => s.notice);
  const close = useUsageStore((s) => s.showQuota);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!notice) return;
    btn.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [notice, close]);
  if (!notice) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60" onClick={() => close(null)}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="quota-title" data-testid="quota-notice" onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-[0_24px_64px_-12px_var(--shadow-pop)]">
        <h2 id="quota-title" className="text-[15px] font-semibold text-[var(--text-primary)]">Monthly limit reached</h2>
        <p className="mt-2 text-[12.5px] leading-snug text-[var(--text-secondary)]">{notice.message}</p>
        <p className="mt-2 text-[12px] leading-snug text-[var(--text-tertiary)]">Everything else on the canvas still works.</p>
        <div className="mt-4 flex gap-2">
          <button ref={btn} onClick={() => close(null)} className="flex-1 text-[13px] font-medium px-4 py-2 rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
            OK
          </button>
          {notice.plan === "free" && (
            <Link href="/pricing" onClick={() => close(null)} className="flex-1 text-center text-[13px] font-medium px-4 py-2 rounded-lg bg-[var(--accent-avax)] text-white hover:bg-[var(--accent-avax)]/85" data-testid="quota-see-plans">
              See plans
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
