"use client";

import {
  FileCode2,
  Box,
  Layers,
  Network,
  Zap,
  Filter,
  Bell,
  Braces,
  StickyNote,
  Mountain,
  Cpu,
  Waypoints,
  Boxes,
  Fingerprint,
  ShieldAlert,
  Terminal,
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";
import type { FlowNodeType } from "@/types/flow";
import type { DragEvent } from "react";
import { useFlowStore } from "@/lib/flow-store";

/** Accent used as text: in the light theme it is darkened so it stays readable on white. */
const ink = (c: string) => `color-mix(in srgb, ${c}, var(--text-primary) var(--ink-mix))`;
import { useWalletFamily } from "@/lib/auth-store";

const PALETTE: {
  type: FlowNodeType;
  label: string;
  hint: string;
  icon: React.ReactNode;
  accent: string;
}[] = [
  {
    type: "contract",
    label: "Contract",
    hint: "Root: name, pragma, inheritance",
    icon: <FileCode2 size={15} />,
    accent: "#e84142",
  },
  {
    type: "variable",
    label: "Variable",
    hint: "State variable declaration",
    icon: <Box size={15} />,
    accent: "#3ddc97",
  },
  {
    type: "struct",
    label: "Struct",
    hint: "Named fields grouped as a type",
    icon: <Layers size={15} />,
    accent: "#5b8def",
  },
  {
    type: "mapping",
    label: "Mapping",
    hint: "Key → value state mapping",
    icon: <Network size={15} />,
    accent: "#c792ea",
  },
  {
    type: "function",
    label: "Function",
    hint: "Signature, params, body",
    icon: <Zap size={15} />,
    accent: "#f0b429",
  },
  {
    type: "modifier",
    label: "Modifier",
    hint: "Guard condition for functions",
    icon: <Filter size={15} />,
    accent: "#ff8a5c",
  },
  {
    type: "event",
    label: "Event",
    hint: "Emittable log declaration",
    icon: <Bell size={15} />,
    accent: "#4fd1c5",
  },
  {
    type: "custom",
    label: "Custom code",
    hint: "Raw Solidity: enums, errors, imports…",
    icon: <Braces size={15} />,
    accent: "#8b93a1",
  },
  {
    type: "note",
    label: "Note",
    hint: "Freeform annotation",
    icon: <StickyNote size={15} />,
    accent: "#5c626c",
  },
];

const SOL_PALETTE: typeof PALETTE = [
  { type: "sol-program", label: "Program", hint: "Root: name and program ID", icon: <Cpu size={15} />, accent: "#14f195" },
  { type: "sol-instruction", label: "Instruction", hint: "Arguments, accounts, handler", icon: <Waypoints size={15} />, accent: "#f0b429" },
  { type: "sol-account", label: "Account", hint: "On-chain data you store", icon: <Boxes size={15} />, accent: "#5b8def" },
  { type: "sol-pda", label: "PDA", hint: "Seeds that derive an account's address", icon: <Fingerprint size={15} />, accent: "#c792ea" },
  { type: "sol-type", label: "Data type", hint: "Struct used in fields and arguments", icon: <Braces size={15} />, accent: "#8aa4d6" },
  { type: "sol-event", label: "Event", hint: "Emitted log with typed fields", icon: <Bell size={15} />, accent: "#4fd1c5" },
  { type: "sol-error", label: "Error codes", hint: "Custom errors with messages", icon: <ShieldAlert size={15} />, accent: "#ff6b6b" },
  { type: "sol-custom", label: "Custom Rust", hint: "Anything the nodes can't express", icon: <Terminal size={15} />, accent: "#8b93a1" },
  { type: "note", label: "Note", hint: "Freeform annotation", icon: <StickyNote size={15} />, accent: "#5c626c" },
];

function onDragStart(e: DragEvent<HTMLDivElement>, type: FlowNodeType) {
  e.dataTransfer.setData("application/flow-node-type", type);
  e.dataTransfer.effectAllowed = "move";
}

interface NodePaletteProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

export function NodePalette({
  mobileOpen,
  onCloseMobile,
  collapsed,
  onToggleCollapsed,
}: NodePaletteProps) {
  const addNodeAuto = useFlowStore((s) => s.addNodeAuto);
  const solana = useWalletFamily() === "solana";
  const PALETTE_ITEMS = solana ? SOL_PALETTE : PALETTE;

  function handleTapAdd(type: FlowNodeType) {
    addNodeAuto(type);
    onCloseMobile();
  }

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-40 lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      <aside
        data-tour="palette"
        className={`fixed inset-y-0 left-0 z-50 w-[260px] transition-transform duration-200 ease-out
          lg:static lg:z-auto lg:translate-x-0 lg:transition-[width] lg:shrink-0
          ${mobileOpen ? "translate-x-0" : "-translate-x-full"}
          ${collapsed ? "lg:w-14" : "lg:w-[210px]"}
          h-full border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] flex flex-col`}
      >
        <div className="h-14 shrink-0 px-4 flex items-center gap-2 border-b border-[var(--border-hairline)]">
          <span className="flex items-center justify-center w-7 h-7 rounded-md bg-[var(--accent-avax)]/15 text-[var(--accent-avax)] shrink-0">
            {solana ? <Cpu size={15} /> : <Mountain size={15} />}
          </span>
          {!collapsed && (
            <div className="min-w-0 flex-1 lg:block">
              <div className="text-[13px] font-semibold leading-tight truncate">
                Flow Builder
              </div>
              <div className="text-[10px] text-[var(--text-tertiary)] leading-tight truncate">
                {solana ? "Solana · Anchor" : "Avalanche C-Chain"}
              </div>
            </div>
          )}

          <button
            onClick={onCloseMobile}
            className="lg:hidden text-[var(--text-tertiary)] hover:text-[var(--text-primary)] p-1 shrink-0"
          >
            <X size={16} />
          </button>
          <button
            onClick={onToggleCollapsed}
            className="hidden lg:flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--text-primary)] p-1 shrink-0"
          >
            {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          </button>
        </div>

        {!collapsed && (
          <div className="px-4 pt-4 pb-2 text-[10px] font-medium uppercase tracking-wider text-[var(--text-tertiary)]">
            Nodes
          </div>
        )}

        {collapsed ? (
          <div className="flex-1 overflow-y-auto thin-scroll flex flex-col items-center gap-1.5 py-3">
            {PALETTE_ITEMS.map((item) => (
              <div
                key={item.type}
                data-tour={`palette-${item.type}`}
                draggable
                onDragStart={(e) => onDragStart(e, item.type)}
                onClick={() => handleTapAdd(item.type)}
                title={`${item.label} — ${item.hint}`}
                className="cursor-grab active:cursor-grabbing flex items-center justify-center w-9 h-9 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-raised)] hover:border-[var(--border-strong)] transition-colors shrink-0"
                style={{ color: ink(item.accent) }}
              >
                {item.icon}
              </div>
            ))}
          </div>
        ) : (
          <div className="px-3 flex flex-col gap-1.5 overflow-y-auto thin-scroll flex-1">
            {PALETTE_ITEMS.map((item) => (
              <div
                key={item.type}
                data-tour={`palette-${item.type}`}
                draggable
                onDragStart={(e) => onDragStart(e, item.type)}
                onClick={() => handleTapAdd(item.type)}
                className="group cursor-grab active:cursor-grabbing flex items-start gap-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-2.5 py-2.5 hover:border-[var(--border-strong)] transition-colors"
              >
                <span
                  className="flex items-center justify-center w-7 h-7 rounded-md shrink-0"
                  style={{ background: `${item.accent}1a`, color: ink(item.accent) }}
                >
                  {item.icon}
                </span>
                <div className="min-w-0">
                  <div className="text-[12px] font-medium text-[var(--text-primary)] leading-tight">
                    {item.label}
                  </div>
                  <div className="text-[10.5px] text-[var(--text-tertiary)] leading-snug mt-0.5">
                    {item.hint}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {!collapsed && (
          <div className="mt-auto px-4 py-4 border-t border-[var(--border-hairline)]">
            <p className="text-[10.5px] text-[var(--text-tertiary)] leading-snug">
              Drag onto the canvas (or tap on touch devices) and connect to a{" "}
              {solana ? "Program" : "Contract"} node to make them members.{solana ? " Flava turns the diagram into Anchor Rust and an IDL; nothing here runs an AI." : " No AI runs on the canvas — ask the Assistant panel to build for you instead."}
            </p>
          </div>
        )}
      </aside>
    </>
  );
}
