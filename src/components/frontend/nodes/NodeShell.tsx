"use client";

import { Handle, Position } from "reactflow";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { useFrontendFlowStore } from "@/lib/frontend/store";
import { useDiagnostics } from "@/components/frontend/diagnostics";

/** Accent used as text: in the light theme it is darkened so it stays readable on white. */
const ink = (c: string) => `color-mix(in srgb, ${c}, var(--text-primary) var(--ink-mix))`;

export const ACCENT: Record<string, string> = {
  page: "#5b8def",
  layout: "#c792ea",
  component: "#3ddc97",
  hook: "#f0b429",
  utility: "#ff8a5c",
  type: "#4fd1c5",
  api: "#e84142",
};

interface Props {
  id: string;
  kind: keyof typeof ACCENT;
  icon: ReactNode;
  eyebrow: string;
  title: string;
  /** Small mono line under the title, e.g. the file the node writes. */
  subtitle?: string;
  selected?: boolean;
  width?: number;
  hasInput?: boolean;
  hasOutput?: boolean;
  children?: ReactNode;
}

export function NodeShell({
  id, kind, icon, eyebrow, title, subtitle, selected, width = 290,
  hasInput = true, hasOutput = true, children,
}: Props) {
  const accent = ACCENT[kind];
  const { errors, warnings } = useDiagnostics(id);
  const hasError = errors.length > 0;
  const hasWarn = !hasError && warnings.length > 0;
  const removeNode = useFrontendFlowStore((s) => s.removeNode);

  function handleDelete() {
    const state = useFrontendFlowStore.getState();
    const links = state.edges.filter((e) => e.source === id || e.target === id).length;
    if (links > 0 && !window.confirm(`Delete this ${eyebrow.toLowerCase()}? Its ${links} connection${links === 1 ? "" : "s"} will be removed too.`)) return;
    removeNode(id);
  }

  const borderColor = hasError ? "#e84142" : hasWarn ? "#f0b429" : selected ? accent : "var(--border-hairline)";
  const shadow = hasError
    ? "0 0 0 1px #e84142, 0 8px 24px -8px #e8414255"
    : hasWarn
    ? "0 0 0 1px #f0b42955, 0 8px 24px -8px #f0b42933"
    : selected
    ? `0 0 0 1px ${accent}, 0 8px 24px -8px ${accent}55`
    : "0 4px 12px -6px rgba(0,0,0,0.4)";

  return (
    <div style={{ width }} className="group rounded-xl overflow-hidden transition-shadow" data-testid={`node-${kind}`}>
      <div className="rounded-xl bg-[var(--bg-surface)] border" style={{ borderColor, boxShadow: shadow }}>
        <div className="h-[3px] w-full" style={{ background: hasError ? "#e84142" : hasWarn ? "#f0b429" : accent }} />
        <div className="px-3.5 pt-3 pb-3">
          <div className="flex items-center gap-2 mb-2.5">
            <span className="flex items-center justify-center w-6 h-6 rounded-md shrink-0" style={{ background: `${accent}1a`, color: ink(accent) }}>
              {icon}
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[9.5px] font-medium uppercase tracking-wider leading-none mb-0.5" style={{ color: ink(accent) }}>
                {eyebrow}
              </div>
              <div className="text-[13px] font-medium text-[var(--text-primary)] leading-tight truncate">{title}</div>
              {subtitle && <div className="text-[9.5px] font-mono text-[var(--text-tertiary)] truncate mt-0.5">{subtitle}</div>}
            </div>
            {hasError && (
              <span title={errors.join(" · ")} className="flex items-center justify-center w-4 h-4 rounded-full bg-[#e84142] text-white text-[9px] font-bold shrink-0 cursor-help">!</span>
            )}
            {hasWarn && (
              <span title={warnings.join(" · ")} className="flex items-center justify-center w-4 h-4 rounded-full bg-[#f0b429] text-black text-[9px] font-bold shrink-0 cursor-help">!</span>
            )}
            <button
              type="button"
              onClick={handleDelete}
              title="Delete node"
              aria-label={`Delete ${eyebrow.toLowerCase()} node`}
              className={`nodrag flex items-center justify-center w-5 h-5 rounded-md shrink-0 text-[var(--text-tertiary)] hover:text-[var(--accent-critical)] hover:bg-[var(--accent-critical)]/10 transition-opacity focus-visible:opacity-100 ${selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}
            >
              <X size={12} />
            </button>
          </div>

          {hasError && (
            <div data-testid="node-error" className="mb-2 px-2 py-1.5 rounded-md bg-[#e84142]/10 border border-[#e84142]/30 text-[9.5px] text-[var(--danger-soft)] leading-snug">
              {errors[0]}
              {errors.length > 1 && <span className="opacity-70"> (+{errors.length - 1} more)</span>}
            </div>
          )}
          {hasWarn && (
            <div data-testid="node-warning" className="mb-2 px-2 py-1.5 rounded-md bg-[#f0b429]/10 border border-[#f0b429]/30 text-[9.5px] text-[var(--accent-warn)] leading-snug">
              {warnings[0]}
              {warnings.length > 1 && <span className="opacity-70"> (+{warnings.length - 1} more)</span>}
            </div>
          )}

          {children}
        </div>
      </div>

      {hasInput && <Handle type="target" position={Position.Left} style={{ top: 24 }} title="Imported by" />}
      {hasOutput && <Handle type="source" position={Position.Right} style={{ top: 24 }} title="Imports" />}
    </div>
  );
}
