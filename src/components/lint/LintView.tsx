"use client";

import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type { LintReport, Severity } from "@/lib/lint/types";
import { SEVERITIES } from "@/lib/lint/types";
import { securityReportMarkdown } from "@/lib/lint/report";
import { downloadBlob } from "@/lib/export-project";

const COLOR: Record<Severity, string> = {
  high: "var(--accent-critical)",
  medium: "var(--accent-warn)",
  low: "var(--accent-signal)",
  info: "var(--text-tertiary)",
};

export function LintView({ report, subject }: { report: LintReport; subject: string }) {
  const total = report.findings.length;
  return (
    <div className="p-4 sm:p-6 max-w-3xl space-y-4" data-testid="lint-view">
      {report.parseError ? (
        <div className="rounded-lg border border-[var(--accent-warn)]/40 bg-[var(--accent-warn)]/10 px-3.5 py-3 flex gap-2.5">
          <AlertTriangle size={15} className="text-[var(--accent-warn)] shrink-0 mt-0.5" />
          <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed" data-testid="lint-parse-error">
            Couldn&apos;t check this code: {report.parseError}
          </p>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2 flex-wrap" data-testid="lint-counts">
            {SEVERITIES.map((s) => (
              <span
                key={s}
                data-testid={`lint-count-${s}`}
                className="inline-flex items-center gap-1.5 text-[11.5px] px-2.5 py-1 rounded-full border border-[var(--border-hairline)] text-[var(--text-secondary)]"
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: COLOR[s] }} />
                <span className="font-medium text-[var(--text-primary)]">{report.counts[s]}</span> {s}
              </span>
            ))}
            <span className="text-[11px] text-[var(--text-tertiary)]">{report.rulesChecked} rules checked</span>
            <button
              type="button"
              data-testid="lint-download"
              onClick={() => downloadBlob(new Blob([securityReportMarkdown(report, subject)], { type: "text/markdown" }), "SECURITY-REPORT.md")}
              className="ml-auto text-[11px] px-2.5 py-1 rounded-full border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Download report
            </button>
          </div>

          {total === 0 ? (
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 py-3 flex gap-2.5" data-testid="lint-clean">
              <CheckCircle2 size={15} className="text-[var(--accent-signal)] shrink-0 mt-0.5" />
              <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
                None of the {report.rulesChecked} checks found a problem in your {subject}. That doesn&apos;t mean it&apos;s safe: these rules only cover common patterns, not your program&apos;s own logic.
              </p>
            </div>
          ) : (
            <ul className="space-y-3" data-testid="lint-list">
              {report.findings.map((f) => (
                <li key={f.id} className="flex items-start gap-2.5 text-[12.5px]" data-testid="lint-finding" data-rule={f.rule} data-severity={f.severity}>
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0" style={{ background: COLOR[f.severity] }} />
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-x-2 gap-y-0.5 flex-wrap">
                      <span className="text-[var(--text-primary)] font-medium">{f.title}</span>
                      <span className="text-[10.5px] uppercase tracking-wide" style={{ color: COLOR[f.severity] }}>{f.severity}</span>
                      {f.scope && <span className="text-[11px] font-mono text-[var(--text-tertiary)]">{f.scope}</span>}
                      {f.line && <span className="text-[11px] font-mono text-[var(--text-tertiary)]">line {f.line}</span>}
                    </div>
                    {f.snippet && (
                      <pre className="mt-1 text-[11px] font-mono text-[var(--text-secondary)] bg-[var(--bg-void)] border border-[var(--border-hairline)] rounded px-2 py-1 overflow-x-auto thin-scroll">{f.snippet}</pre>
                    )}
                    <p className="text-[var(--text-tertiary)] mt-1 leading-snug">{f.description}</p>
                    <p className="text-[var(--text-secondary)] mt-0.5 leading-snug">{f.recommendation}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <p className="text-[10.5px] text-[var(--text-tertiary)] leading-relaxed">
        A free, rule-based first pass that runs in your browser and uses no quota. It is not a substitute for an audit
        {report.language === "solidity" ? " — the AI audit tab goes deeper" : ""}.
      </p>
    </div>
  );
}
