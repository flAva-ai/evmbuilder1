"use client";
import { useState } from "react";
import { Check, Copy, Download, CircleAlert, Loader2, ShieldCheck } from "lucide-react";
import { useCompile } from "@/components/frontend/diagnostics";
import { highlightTs } from "@/lib/frontend/highlight";
import { downloadFrontendProject } from "@/lib/frontend/project";

export function FrontendCodePanel({ mobileOpen = false }: { mobileOpen?: boolean }) {
  const { compiled, syntax, status } = useCompile();
  const [selected, setSelected] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const fileList = Object.keys(compiled.files).sort();
  const active = selected && compiled.files[selected] ? selected : fileList[0] ?? null;
  const code = active ? compiled.files[active] : null;
  const issues = active ? syntax[active] ?? [] : [];

  async function copy() {
    if (!code) return;
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <aside className={`${mobileOpen ? "flex flex-1" : "hidden lg:flex"} lg:flex-none w-full lg:w-[380px] shrink-0 lg:border-l border-[var(--border-hairline)] bg-[var(--bg-surface)] flex-col min-h-0`} aria-label="Generated code">
      <div className="flex items-center gap-2 px-3 py-2.5 border-b border-[var(--border-hairline)]">
        <span className="text-[12px] font-medium">Generated TypeScript</span>
        {fileList.length > 0 && <span className="text-[10px] text-[var(--text-tertiary)]">{fileList.length} file{fileList.length === 1 ? "" : "s"}</span>}
        <span className="ml-auto flex items-center gap-1 text-[10px]" data-testid="syntax-status" data-status={status}>
          {status === "checking" && <><Loader2 size={11} className="animate-spin" /> checking</>}
          {status === "ok" && <span className="flex items-center gap-1 text-[var(--accent-signal)]"><ShieldCheck size={12} /> syntax OK</span>}
          {status === "errors" && <span className="flex items-center gap-1 text-[var(--accent-critical)]"><CircleAlert size={12} /> syntax errors</span>}
          {status === "unavailable" && <span className="text-[var(--text-tertiary)]">syntax check offline</span>}
        </span>
      </div>

      {compiled.errors.length > 0 && (
        <div data-testid="compile-errors" className="m-2 mb-0 px-2.5 py-2 rounded-md bg-[var(--danger-bg)] border border-[#e84142]/30 text-[10.5px] text-[var(--danger-text)] space-y-0.5 max-h-28 overflow-y-auto thin-scroll">
          {compiled.errors.map((e, i) => <div key={i}>{e}</div>)}
          <div className="opacity-70">Nodes with errors are left out of the output until fixed.</div>
        </div>
      )}
      {compiled.warnings.length > 0 && (
        <div data-testid="compile-warnings" className="m-2 mb-0 px-2.5 py-2 rounded-md bg-[#f0b429]/10 border border-[#f0b429]/30 text-[10.5px] text-[var(--accent-warn)] space-y-0.5">
          {compiled.warnings.map((w, i) => <div key={i}>{w}</div>)}
        </div>
      )}

      {fileList.length > 0 && (
        <div className="flex gap-1 overflow-x-auto thin-scroll px-2 pt-2 pb-1 shrink-0">
          {fileList.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setSelected(f)}
              title={f}
              data-testid="file-tab"
              className={`shrink-0 px-2 py-1 rounded-md text-[10.5px] font-mono border ${f === active
                ? "border-[var(--border-strong)] bg-[var(--bg-raised)] text-[var(--text-primary)]"
                : "border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"} ${syntax[f] ? "!text-[var(--accent-critical)]" : ""}`}
            >
              {f.split("/").pop()}
            </button>
          ))}
        </div>
      )}
      {active && (
        <div className="flex items-center gap-2 px-3 py-1">
          <span className="flex-1 min-w-0 text-[10px] font-mono text-[var(--text-tertiary)] truncate" data-testid="active-path">{active}</span>
          <button type="button" onClick={copy} aria-label="Copy file"
            className="flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] border border-[var(--border-hairline)] bg-[var(--bg-raised)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
            {copied ? <><Check size={11} /> Copied</> : <><Copy size={11} /> Copy</>}
          </button>
        </div>
      )}

      <div className="relative flex-1 min-h-0 overflow-auto thin-scroll">
        {code ? (
          <>
            <pre data-testid="code" className="px-3 py-2 text-[11px] leading-relaxed font-mono text-[var(--text-primary)] whitespace-pre">{highlightTs(code)}</pre>
            {issues.length > 0 && (
              <div className="mx-3 mb-3 px-2.5 py-2 rounded-md bg-[var(--danger-bg)] text-[10.5px] text-[var(--danger-text)]">
                {issues.map((i, n) => <div key={n}>line {i.line}:{i.column} — {i.message}</div>)}
              </div>
            )}
          </>
        ) : (
          <div className="h-full flex items-center justify-center text-center text-xs text-[var(--text-tertiary)] p-6">
            Add nodes to see<br />the generated code here
          </div>
        )}
      </div>

      {fileList.length > 0 && (
        <div className="p-2 border-t border-[var(--border-hairline)]">
          <button type="button" data-testid="download-zip" onClick={() => downloadFrontendProject(compiled.files)}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs border border-[var(--border-hairline)] bg-[var(--bg-raised)] text-[var(--text-primary)] hover:border-[var(--border-strong)]">
            <Download size={13} /> Download project (.zip)
          </button>
        </div>
      )}
    </aside>
  );
}
