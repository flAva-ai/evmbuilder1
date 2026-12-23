"use client";

import { ShieldAlert } from "lucide-react";
import type { LintReport } from "@/lib/lint/types";
import { blockingFindings } from "@/lib/lint/report";

/** Shown above the deploy form when the scan found high-severity problems. It warns; it never blocks. */
export function SecurityNotice({ report, onReview }: { report: LintReport | null; onReview?: () => void }) {
  const high = blockingFindings(report);
  if (!high.length) return null;
  return (
    <div className="rounded-lg border border-[var(--accent-critical)]/40 bg-[var(--accent-critical)]/10 px-3.5 py-3 flex gap-2.5" data-testid="security-warning">
      <ShieldAlert size={15} className="text-[var(--accent-critical)] shrink-0 mt-0.5" />
      <div className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        The security scan found {high.length} high-severity {high.length === 1 ? "problem" : "problems"}: {high.map((f) => f.title).join("; ")}.
        Deploying to a network with real funds is irreversible for an immutable contract or program.
        {onReview && (
          <>
            {" "}
            <button type="button" onClick={onReview} className="underline text-[var(--text-primary)]" data-testid="security-review">Review findings</button>
          </>
        )}
      </div>
    </div>
  );
}
