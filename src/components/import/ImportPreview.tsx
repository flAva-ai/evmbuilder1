"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronRight, Info, Loader2, XCircle } from "lucide-react";
import { ACCENT } from "@/components/nodes/NodeShell";
import type { ImportDiagnostic, ImportResult, ImportStats } from "@/lib/solidity-import";

export type PreviewStatus = "empty" | "parsing" | "done" | "too-large";

interface ImportPreviewProps {
  status: PreviewStatus;
  result: ImportResult | null;
  onGoToLine: (line: number, column?: number) => void;
}

const STAT_LABELS: { key: keyof ImportStats; label: string; kind: string }[] = [
  { key: "contracts", label: "contract", kind: "contract" },
  { key: "variables", label: "variable", kind: "variable" },
  { key: "mappings", label: "mapping", kind: "mapping" },
  { key: "structs", label: "struct", kind: "struct" },
  { key: "events", label: "event", kind: "event" },
  { key: "modifiers", label: "modifier", kind: "modifier" },
  { key: "functions", label: "function", kind: "function" },
  { key: "custom", label: "custom code", kind: "custom" },
];

const KIND_BADGE: Record<string, string> = {
  contract: "contract",
  abstract: "abstract",
  interface: "interface",
  library: "library",
};

function levelIcon(level: ImportDiagnostic["level"]) {
  if (level === "error") return <XCircle size={13} className="text-[var(--accent-critical)]" />;
  if (level === "warning") return <AlertTriangle size={13} className="text-[var(--accent-warn)]" />;
  return <Info size={13} className="text-[var(--text-tertiary)]" />;
}

function DiagnosticList({
  items,
  onGoToLine,
}: {
  items: ImportDiagnostic[];
  onGoToLine: (line: number, column?: number) => void;
}) {
  if (items.length === 0) return null;
  return (
    <ul className="space-y-1.5">
      {items.map((d, i) => (
        <li key={i} className="flex items-start gap-2 text-[12px] leading-snug">
          <span className="mt-0.5 shrink-0">{levelIcon(d.level)}</span>
          <span className="text-[var(--text-secondary)] min-w-0 break-words">
            {d.line ? (
              <button
                type="button"
                onClick={() => onGoToLine(d.line!, d.column)}
                className="font-mono text-[11px] text-[var(--text-primary)] underline decoration-dotted underline-offset-2 hover:text-[var(--accent-signal)] mr-1.5"
                title="Jump to this line in the source"
              >
                Line {d.line}
                {d.column ? `:${d.column}` : ""}
              </button>
            ) : null}
            {d.message}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Outline({ result }: { result: ImportResult }) {
  const [openName, setOpenName] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      {result.contracts.map((c) => {
        const open = openName === c.name;
        return (
          <div
            key={c.name}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)]"
          >
            <button
              type="button"
              onClick={() => setOpenName(open ? null : c.name)}
              aria-expanded={open}
              className="w-full flex items-center gap-2 px-3 py-2 text-left"
            >
              <ChevronRight
                size={12}
                className={`text-[var(--text-tertiary)] transition-transform shrink-0 ${open ? "rotate-90" : ""}`}
              />
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ background: ACCENT.contract }}
              />
              <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                {c.name}
              </span>
              <span className="text-[9.5px] uppercase tracking-wide text-[var(--text-tertiary)] border border-[var(--border-hairline)] rounded px-1 py-px shrink-0">
                {KIND_BADGE[c.kind] ?? c.kind}
              </span>
              <span className="ml-auto text-[10.5px] text-[var(--text-tertiary)] shrink-0">
                {c.members.length} member{c.members.length === 1 ? "" : "s"}
              </span>
            </button>
            {open && (
              <ul className="px-3 pb-2.5 pt-0.5 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                {c.members.length === 0 && (
                  <li className="text-[11.5px] text-[var(--text-tertiary)]">Empty contract</li>
                )}
                {c.members.map((m, i) => (
                  <li key={i} className="flex items-center gap-2 min-w-0 text-[11.5px]">
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ background: ACCENT[m.type] ?? ACCENT.custom }}
                    />
                    <span className="text-[var(--text-secondary)] truncate font-mono">
                      {m.name || "(unnamed)"}
                    </span>
                    <span className="text-[10px] text-[var(--text-tertiary)] shrink-0">{m.type}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ImportPreview({ status, result, onGoToLine }: ImportPreviewProps) {
  if (status === "empty") {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 gap-3">
        <p className="text-[13px] text-[var(--text-secondary)] max-w-sm leading-relaxed">
          Paste or upload a Solidity file and its nodes appear here as you type.
        </p>
        <ul className="text-[11.5px] text-[var(--text-tertiary)] leading-relaxed space-y-1 max-w-sm text-left list-disc pl-4">
          <li>Contracts, interfaces, libraries and abstract contracts</li>
          <li>State variables, mappings, structs, events, modifiers and functions</li>
          <li>Function bodies are copied exactly as written</li>
          <li>Anything the nodes can&apos;t express is kept as a Custom code node — nothing is dropped</li>
        </ul>
      </div>
    );
  }

  if (status === "too-large") {
    return (
      <div className="p-5 text-[12.5px] text-[var(--accent-critical)] leading-relaxed">
        That file is larger than the 1.5 MB limit. Single contracts are far smaller than this — check that you
        picked the right file.
      </div>
    );
  }

  if (status === "parsing" || !result) {
    return (
      <div className="h-full flex items-center justify-center gap-2 text-[12px] text-[var(--text-tertiary)]">
        <Loader2 size={14} className="animate-spin" />
        Reading your contract…
      </div>
    );
  }

  const errors = result.diagnostics.filter((d) => d.level === "error");
  const others = result.diagnostics.filter((d) => d.level !== "error");

  if (!result.ok) {
    return (
      <div className="p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--accent-critical)]">
          <XCircle size={15} />
          {errors.length > 1 ? `${errors.length} problems to fix first` : "Can’t import this yet"}
        </div>
        <DiagnosticList items={errors.length ? errors : result.diagnostics} onGoToLine={onGoToLine} />
        {others.length > 0 && <DiagnosticList items={others} onGoToLine={onGoToLine} />}
      </div>
    );
  }

  const nodeCount = result.nodes.length;
  return (
    <div className="p-4 sm:p-5 space-y-4">
      <div>
        <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--accent-signal)]">
          <CheckCircle2 size={15} />
          Ready to import
        </div>
        <p className="text-[12px] text-[var(--text-tertiary)] mt-1">
          {nodeCount} node{nodeCount === 1 ? "" : "s"} across {result.stats.contracts} contract
          {result.stats.contracts === 1 ? "" : "s"}
        </p>
        <div className="flex flex-wrap gap-1.5 mt-2.5">
          {STAT_LABELS.filter((s) => result.stats[s.key] > 0).map((s) => (
            <span
              key={s.key}
              className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] rounded-md border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-2 py-1"
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: ACCENT[s.kind] }} />
              {result.stats[s.key]} {s.label}
              {result.stats[s.key] === 1 || s.key === "custom" ? "" : "s"}
            </span>
          ))}
        </div>
      </div>

      {others.length > 0 && (
        <div>
          <div className="text-[10.5px] uppercase tracking-wide text-[var(--text-tertiary)] mb-1.5">
            Notes
          </div>
          <DiagnosticList items={others} onGoToLine={onGoToLine} />
        </div>
      )}

      <div>
        <div className="text-[10.5px] uppercase tracking-wide text-[var(--text-tertiary)] mb-1.5">
          What will be created
        </div>
        <Outline result={result} />
      </div>
    </div>
  );
}
