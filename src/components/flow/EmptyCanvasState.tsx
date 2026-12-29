"use client";

import { FileInput, Workflow } from "lucide-react";
import { useFlowStore } from "@/lib/flow-store";
import { useTourStore } from "@/lib/tour-store";
import { useImportStore } from "@/lib/import-store";
import { IMPORT_EXAMPLES } from "@/lib/import-examples";
import { TEMPLATES } from "@/lib/templates";

const ICON_ACCENT = ["var(--accent-avax)", "var(--accent-signal)", "var(--accent-link)", "var(--accent-warn)", "#c792ea", "#4fd1c5"];

export function EmptyCanvasState() {
  const loadTemplate = useFlowStore((s) => s.loadTemplate);
  const openImport = useImportStore((s) => s.openDialog);

  return (
    <div className="absolute inset-0 flex pointer-events-none overflow-y-auto py-8">
      <div className="text-center max-w-md pointer-events-auto px-4 m-auto">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-[var(--bg-raised)] border border-[var(--border-hairline)] mb-4">
          <Workflow size={20} className="text-[var(--text-tertiary)]" />
        </div>
        <h2 className="text-[15px] font-semibold mb-1.5">
          Your canvas is empty
        </h2>
        <p className="text-[12.5px] text-[var(--text-tertiary)] leading-relaxed mb-4">
          Drag nodes from the left panel to build a pipeline, ask the
          Assistant to build for you, bring in Solidity you already have,
          or start from a template:
        </p>

        <button
          onClick={() => useTourStore.getState().start("evm")}
          className="mb-3 w-full text-[12.5px] font-medium px-3 py-2 rounded-lg border border-[var(--accent-signal)]/50 text-[var(--accent-signal)] hover:bg-[var(--accent-signal)]/10"
          data-testid="empty-tour"
        >
          New here? Take the 5-minute tour: build and deploy a contract
        </button>

        <div className="rounded-lg border border-[var(--accent-signal)]/30 bg-[var(--accent-signal)]/[0.06] px-3.5 py-3 mb-3 text-left flex items-start gap-3">
          <span className="mt-0.5 flex items-center justify-center w-7 h-7 rounded-md bg-[var(--accent-signal)]/15 text-[var(--accent-signal)] shrink-0">
            <FileInput size={14} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">Import Solidity</div>
            <div className="text-[10.5px] text-[var(--text-tertiary)] leading-snug mt-0.5">
              Paste a contract, upload a .sol file, or just drop one on this window — it becomes editable nodes.
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              <button
                onClick={() => openImport()}
                className="text-[11.5px] font-medium px-2.5 py-1.5 rounded-md bg-[var(--accent-signal)] text-[var(--bg-void)] hover:opacity-85 transition-opacity"
              >
                Import Solidity
              </button>
              <button
                onClick={() => {
                  const ex = IMPORT_EXAMPLES[0];
                  openImport({ source: ex.code, fileName: `${ex.key}.sol` });
                }}
                className="text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] hover:border-[var(--border-strong)]"
              >
                Try an example
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
          {TEMPLATES.map((t, i) => (
            <button
              key={t.key}
              onClick={() => loadTemplate(t.key)}
              className="flex items-start gap-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2.5 hover:border-[var(--border-strong)] transition-colors"
            >
              <span
                className="mt-1 w-1.5 h-1.5 rounded-full shrink-0"
                style={{ background: ICON_ACCENT[i % ICON_ACCENT.length] }}
              />
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[var(--text-primary)]">
                  {t.title}
                </div>
                <div className="text-[10.5px] text-[var(--text-tertiary)] leading-snug mt-0.5">
                  {t.description}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
