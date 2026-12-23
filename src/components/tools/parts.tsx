"use client";

import { useState } from "react";
import { Check, Copy, Download, Loader2 } from "lucide-react";

export const label = "text-[10px] uppercase tracking-wide text-[var(--text-tertiary)] mb-1.5";
export const inputCls =
  "flex-1 min-w-0 text-[11.5px] font-mono bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md px-2 py-1.5 text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]";
export const btnCls =
  "flex items-center gap-1.5 text-[11.5px] font-medium px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors";
export const primaryBtn =
  "flex items-center gap-1.5 text-[12px] font-medium px-3 py-1.5 rounded-md bg-[var(--accent-avax)] text-white hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity";

export function Busy({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-tertiary)]">
      <Loader2 size={12} className="animate-spin" />
      {children}
    </span>
  );
}

export function Note({ tone = "info", children, testid }: { tone?: "info" | "warn" | "error" | "ok"; children: React.ReactNode; testid?: string }) {
  const color = tone === "error" ? "var(--accent-critical)" : tone === "warn" ? "var(--accent-warn)" : tone === "ok" ? "var(--accent-signal)" : "var(--text-secondary)";
  return (
    <p className="text-[11.5px] leading-snug" style={{ color }} data-testid={testid}>
      {children}
    </p>
  );
}

export function Box({ children, testid }: { children: React.ReactNode; testid?: string }) {
  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 py-2.5" data-testid={testid}>
      {children}
    </div>
  );
}

export function Row({ k, children, testid }: { k: string; children: React.ReactNode; testid?: string }) {
  return (
    <div className="flex gap-3 text-[11.5px] py-1 border-t border-[var(--border-hairline)] first:border-t-0" data-testid={testid}>
      <span className="w-32 shrink-0 text-[var(--text-tertiary)]">{k}</span>
      <span className="min-w-0 break-all font-mono text-[var(--text-primary)]">{children}</span>
    </div>
  );
}

export interface PreviewFile {
  path: string;
  content: string;
}

export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** A set of generated files: pick one, read it, copy it or download it. */
export function FilePreview({ files, testid = "file-preview" }: { files: PreviewFile[]; testid?: string }) {
  const [i, setI] = useState(0);
  const [copied, setCopied] = useState(false);
  const f = files[Math.min(i, files.length - 1)];
  if (!f) return null;
  return (
    <div data-testid={testid}>
      <div className="flex items-center gap-1 flex-wrap mb-1.5">
        {files.map((x, k) => (
          <button
            key={x.path}
            onClick={() => setI(k)}
            aria-pressed={k === i}
            className={`text-[11px] font-mono px-2 py-1 rounded-md ${k === i ? "bg-[var(--bg-raised)] text-[var(--text-primary)]" : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"}`}
          >
            {x.path}
          </button>
        ))}
        <span className="ml-auto flex items-center gap-1">
          <button
            className={btnCls}
            onClick={async () => {
              await navigator.clipboard.writeText(f.content).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            }}
            data-testid="file-copy"
          >
            {copied ? <Check size={12} /> : <Copy size={12} />} Copy
          </button>
          <button className={btnCls} onClick={() => downloadText(f.path.split("/").pop() ?? "file.txt", f.content)} aria-label={`Download ${f.path}`}>
            <Download size={12} />
          </button>
        </span>
      </div>
      <pre className="text-[11px] leading-relaxed font-mono text-[var(--text-secondary)] bg-[var(--bg-void)] border border-[var(--border-hairline)] rounded-lg px-3 py-2.5 overflow-auto thin-scroll max-h-96" data-testid="file-content">
        {f.content}
      </pre>
    </div>
  );
}

/** Sub-navigation for a Tools tab. */
export function SubTabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="flex items-center gap-1 overflow-x-auto thin-scroll pb-1" role="tablist" aria-label="Tools">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          data-testid={`tool-tab-${t.id}`}
          onClick={() => onChange(t.id)}
          className={`shrink-0 text-[11.5px] font-medium px-3 py-1.5 rounded-md transition-colors ${value === t.id ? "bg-[var(--bg-raised)] text-[var(--text-primary)]" : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
