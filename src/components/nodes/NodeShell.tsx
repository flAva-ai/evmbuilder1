"use client";

import { Handle, Position, useNodeId } from "reactflow";
import { X } from "lucide-react";
import type { ReactNode } from "react";

/** Accent used as text: in the light theme it is darkened so it stays readable on white. */
const ink = (c: string) => `color-mix(in srgb, ${c}, var(--text-primary) var(--ink-mix))`;
import { useFlowStore } from "@/lib/flow-store";

export const ACCENT: Record<string, string> = {
  contract: "#e84142",
  variable: "#3ddc97",
  struct:   "#5b8def",
  mapping:  "#c792ea",
  function: "#f0b429",
  modifier: "#ff8a5c",
  event:    "#4fd1c5",
  custom:   "#8b93a1",
  note:     "#5c626c",
  "sol-program":     "#14f195",
  "sol-instruction": "#f0b429",
  "sol-account":     "#5b8def",
  "sol-type":        "#8aa4d6",
  "sol-pda":         "#c792ea",
  "sol-event":       "#4fd1c5",
  "sol-error":       "#ff6b6b",
  "sol-custom":      "#8b93a1",
};

interface NodeShellProps {
  kind: keyof typeof ACCENT;
  icon: ReactNode;
  eyebrow: string;
  title: string;
  hasInput?: boolean;
  hasOutput?: boolean;
  selected?: boolean;
  width?: number;
  children?: ReactNode;
  /** Shown as a red badge + border — e.g. duplicate name */
  errors?: string[];
  /** Shown as an amber badge — e.g. no functions connected */
  warnings?: string[];
}

export function NodeShell({
  kind,
  icon,
  eyebrow,
  title,
  hasInput = true,
  hasOutput = true,
  selected,
  width = 260,
  children,
  errors = [],
  warnings = [],
}: NodeShellProps) {
  const accent = ACCENT[kind];
  const hasError = errors.length > 0;
  const hasWarn  = !hasError && warnings.length > 0;

  const nodeId = useNodeId();
  const removeNode = useFlowStore((s) => s.removeNode);

  function handleDelete() {
    if (!nodeId) return;
    if (kind === "contract" || kind === "sol-program") {
      const state = useFlowStore.getState();
      const members = state.edges.filter((e) => e.source === nodeId).length;
      if (
        members > 0 &&
        !window.confirm(
          `Delete this ${kind === "contract" ? "contract" : "program"}? Its ${members} member node${members === 1 ? "" : "s"} stay on the canvas but are no longer connected to it.`
        )
      ) {
        return;
      }
    }
    removeNode(nodeId);
  }

  const borderColor = hasError
    ? "#e84142"
    : hasWarn
    ? "#f0b429"
    : selected
    ? accent
    : "var(--border-hairline)";

  const shadow = hasError
    ? "0 0 0 1px #e84142, 0 8px 24px -8px #e8414255"
    : hasWarn
    ? "0 0 0 1px #f0b42955, 0 8px 24px -8px #f0b42933"
    : selected
    ? `0 0 0 1px ${accent}, 0 8px 24px -8px ${accent}55`
    : "0 4px 12px -6px rgba(0,0,0,0.4)";

  return (
    <div style={{ width }} className="group rounded-xl overflow-hidden transition-shadow">
      <div
        className="rounded-xl bg-[var(--bg-surface)] border"
        style={{ borderColor, boxShadow: shadow }}
      >
        {/* accent top bar */}
        <div
          className="h-[3px] w-full"
          style={{ background: hasError ? "#e84142" : hasWarn ? "#f0b429" : accent }}
        />

        <div className="px-3.5 pt-3 pb-3">
          <div className="flex items-center gap-2 mb-2.5">
            <span
              className="flex items-center justify-center w-6 h-6 rounded-md shrink-0"
              style={{ background: `${accent}1a`, color: ink(accent) }}
            >
              {icon}
            </span>
            <div className="flex-1 min-w-0">
              <div
                className="text-[9.5px] font-medium uppercase tracking-wider leading-none mb-0.5"
                style={{ color: ink(accent) }}
              >
                {eyebrow}
              </div>
              <div className="text-[13px] font-medium text-[var(--text-primary)] leading-tight truncate">
                {title}
              </div>
            </div>
            {/* conflict badges */}
            {hasError && (
              <span
                title={errors.join(" · ")}
                className="flex items-center justify-center w-4 h-4 rounded-full bg-[#e84142] text-white text-[9px] font-bold shrink-0 cursor-help"
              >
                !
              </span>
            )}
            {hasWarn && (
              <span
                title={warnings.join(" · ")}
                className="flex items-center justify-center w-4 h-4 rounded-full bg-[#f0b429] text-black text-[9px] font-bold shrink-0 cursor-help"
              >
                !
              </span>
            )}
            {/* delete — always visible when selected or hovered; Backspace/Delete also work */}
            <button
              type="button"
              onClick={handleDelete}
              title="Delete node"
              aria-label={`Delete ${eyebrow.toLowerCase()} node`}
              className={`nodrag flex items-center justify-center w-5 h-5 rounded-md shrink-0 text-[var(--text-tertiary)] hover:text-[var(--accent-critical)] hover:bg-[var(--accent-critical)]/10 transition-opacity focus-visible:opacity-100 ${
                selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
              }`}
            >
              <X size={12} />
            </button>
          </div>

          {/* inline error/warning messages */}
          {hasError && (
            <div className="mb-2 px-2 py-1.5 rounded-md bg-[#e84142]/10 border border-[#e84142]/30 text-[9.5px] text-[#ff8a8a] leading-snug">
              {errors[0]}
              {errors.length > 1 && <span className="text-[#e84142]/70"> (+{errors.length - 1} more)</span>}
            </div>
          )}
          {hasWarn && (
            <div className="mb-2 px-2 py-1.5 rounded-md bg-[#f0b429]/10 border border-[#f0b429]/30 text-[9.5px] text-[#f0b429] leading-snug">
              {warnings[0]}
              {warnings.length > 1 && <span className="text-[#f0b429]/70"> (+{warnings.length - 1} more)</span>}
            </div>
          )}

          {children}
        </div>
      </div>

      {hasInput  && <Handle type="target" position={Position.Left}  style={{ top: 24 }} />}
      {hasOutput && <Handle type="source" position={Position.Right} style={{ top: 24 }} />}
    </div>
  );
}
