"use client";

import { useRef, useState } from "react";
import { Trash2, Menu, Sparkles, Clapperboard, Pencil, FileInput } from "lucide-react";
import { useFlowStore } from "@/lib/flow-store";
import { useDemoStore } from "@/lib/demo-store";
import { useImportStore } from "@/lib/import-store";
import { TemplateMenuButton } from "./TemplateMenuButton";
import { WalletButton } from "./WalletButton";

interface TopBarProps {
  onOpenPalette: () => void;
  onOpenAssistant: () => void;
}

export function TopBar({ onOpenPalette, onOpenAssistant }: TopBarProps) {
  const nodes = useFlowStore((s) => s.nodes);
  const demoEnabled = useDemoStore((s) => s.enabled);
  const toggleDemo = useDemoStore((s) => s.toggle);
  const openImport = useImportStore((s) => s.openDialog);

  // Editable flow title
  const [title, setTitle] = useState("Untitled flow");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const inputRef = useRef<HTMLInputElement>(null);

  function startEdit() {
    setDraft(title);
    setEditing(true);
    setTimeout(() => {
      inputRef.current?.select();
    }, 0);
  }

  function commitEdit() {
    const trimmed = draft.trim();
    if (trimmed) setTitle(trimmed);
    setEditing(false);
  }

  function handleClear() {
    useFlowStore.setState({ nodes: [], edges: [], deployTarget: null });
  }

  return (
    <header className="h-14 shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] flex items-center justify-between px-3 sm:px-5 gap-2">
      <div className="flex items-center gap-2 min-w-0">
        <button
          onClick={onOpenPalette}
          className="lg:hidden flex items-center justify-center w-8 h-8 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
        >
          <Menu size={15} />
        </button>

        {/* Editable title */}
        <div className="min-w-0">
          {editing ? (
            <input
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitEdit}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitEdit();
                if (e.key === "Escape") setEditing(false);
              }}
              className="text-[13.5px] font-semibold bg-transparent border-b border-[var(--accent-signal)] outline-none text-[var(--text-primary)] w-[180px] sm:w-[240px]"
              autoFocus
            />
          ) : (
            <button
              onClick={startEdit}
              className="group flex items-center gap-1.5 text-left"
              title="Click to rename"
            >
              <h1 className="text-[13.5px] font-semibold leading-tight truncate text-[var(--text-primary)]">
                {title}
              </h1>
              <Pencil
                size={10}
                className="text-[var(--text-tertiary)] opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
              />
            </button>
          )}
          <p className="hidden sm:block text-[10.5px] text-[var(--text-tertiary)] leading-tight truncate">
            {nodes.length} node{nodes.length === 1 ? "" : "s"} · see the Code tab
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <button
          onClick={toggleDemo}
          title="Demo mode: mocks the AI Assistant and Audit with scripted responses — no API calls."
          className={`flex items-center gap-1.5 text-[11.5px] font-medium px-2.5 sm:px-3 py-1.5 rounded-md border transition-colors ${
            demoEnabled
              ? "border-purple-400/40 bg-purple-400/10 text-purple-300"
              : "border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Clapperboard size={12} />
          <span className="hidden sm:inline">Demo{demoEnabled ? " on" : ""}</span>
        </button>
        <button
          onClick={handleClear}
          disabled={nodes.length === 0}
          className="flex items-center gap-1.5 text-[11.5px] font-medium px-2.5 sm:px-3 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors"
        >
          <Trash2 size={12} />
          <span className="hidden sm:inline">Clear</span>
        </button>
        <button
          onClick={() => openImport()}
          title="Turn existing Solidity into nodes — paste it, upload a .sol file, or drop one onto the window."
          aria-label="Import Solidity"
          className="flex items-center gap-1.5 text-[11.5px] font-medium px-2.5 sm:px-3 py-1.5 rounded-md border border-[var(--accent-signal)]/40 text-[var(--accent-signal)] hover:bg-[var(--accent-signal)]/10 transition-colors"
        >
          <FileInput size={12} />
          <span className="hidden sm:inline">Import</span>
        </button>
        <TemplateMenuButton compactLabel />
        <WalletButton />
        <button
          onClick={onOpenAssistant}
          className="lg:hidden flex items-center justify-center w-8 h-8 rounded-md border border-[var(--border-hairline)] text-[var(--accent-signal)] hover:border-[var(--accent-signal)] shrink-0"
        >
          <Sparkles size={15} />
        </button>
      </div>
    </header>
  );
}
