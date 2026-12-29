"use client";

import { useMemo, useState } from "react";
import { ReactFlowProvider } from "reactflow";
import { FileCode2, Rocket, Search, Wallet, Workflow, Wrench } from "lucide-react";
import { NodePalette } from "@/components/panels/NodePalette";
import { useTourStore } from "@/lib/tour-store";
import { GuideBanner } from "@/components/guide/GuideBanner";
import { TopBar } from "@/components/panels/TopBar";
import { FlowCanvas } from "@/components/flow/FlowCanvas";
import { SolanaCodeView } from "./SolanaCodeView";
import { SolanaImportDialog } from "./SolanaImportDialog";
import { SolanaDeployPanel } from "./SolanaDeployPanel";
import { SolanaInspect } from "./SolanaInspect";
import { SolanaTools } from "./SolanaTools";
import { SolanaWalletTools } from "@/components/auth/AuthGate";
import { SolanaCompileContext } from "@/components/nodes/solana-context";
import { useFlowStore } from "@/lib/flow-store";
import { compileToAnchor } from "@/lib/solana/anchor-compiler";
import { SOLANA_TEMPLATES } from "@/lib/solana/templates";
import { Cpu } from "lucide-react";

type View = "canvas" | "code" | "deploy" | "inspect" | "tools" | "wallet";

function EmptyState() {
  const load = useFlowStore((s) => s.loadSolanaTemplate);
  const add = useFlowStore((s) => s.addNodeAuto);
  return (
    <div className="absolute inset-0 flex items-center justify-center pointer-events-none p-4" data-testid="solana-empty">
      <div className="pointer-events-auto max-w-md w-full rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 p-6 text-center">
        <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-[var(--accent-sol)]/15 text-[var(--accent-sol)] mb-3"><Cpu size={18} /></span>
        <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">Build a Solana program</h2>
        <p className="text-[12.5px] text-[var(--text-secondary)] mt-1.5 leading-snug">
          Start with a Program node, connect instructions and accounts, and Flava writes the Anchor Rust and the IDL.
        </p>
        <button onClick={() => add("sol-program")} className="mt-4 w-full text-[12.5px] font-medium px-4 py-2 rounded-lg bg-[var(--accent-avax)] text-white hover:bg-[var(--accent-avax)]/85">
          Add a Program node
        </button>
        <button onClick={() => useTourStore.getState().start("solana")} className="mt-2 w-full text-[12.5px] font-medium px-4 py-2 rounded-lg border border-[var(--accent-signal)]/50 text-[var(--accent-signal)] hover:bg-[var(--accent-signal)]/10" data-testid="empty-tour">
          New here? Take the 5-minute tour
        </button>
        <div className="mt-4 text-[10.5px] uppercase tracking-wider text-[var(--text-tertiary)]">or start from</div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {SOLANA_TEMPLATES.map((t) => (
            <button key={t.key} onClick={() => load(t.key)} title={t.description} className="text-[12px] px-3 py-2 rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]">
              {t.title}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SolanaWorkspace() {
  const nodes = useFlowStore((s) => s.nodes);
  const edges = useFlowStore((s) => s.edges);
  const deployTarget = useFlowStore((s) => s.deployTarget);
  const [paletteMobileOpen, setPaletteMobileOpen] = useState(false);
  const [paletteCollapsed, setPaletteCollapsed] = useState(false);
  const [view, setView] = useState<View>("canvas");

  const result = useMemo(() => compileToAnchor(nodes, edges, { target: deployTarget }), [nodes, edges, deployTarget]);
  const ctx = useMemo(() => ({ issues: result.issues, accountSizes: result.accountSizes }), [result]);
  const hasIssue = result.errors.length > 0;
  const programNodeId = useMemo(() => {
    const programs = nodes.filter((n) => n.type === "sol-program");
    return (programs.find((n) => (n.data as { name?: string }).name === result.programName) ?? programs[0])?.id ?? null;
  }, [nodes, result.programName]);

  const tab = (v: View, label: string, icon: React.ReactNode, badge?: boolean) => (
    <button
      key={v}
      onClick={() => setView(v)}
      data-tour={`soltab-${v}`}
      aria-pressed={view === v}
      className={`relative flex items-center gap-1.5 text-[11.5px] font-medium px-3 py-1.5 rounded-md transition-colors ${view === v ? "bg-[var(--bg-raised)] text-[var(--text-primary)]" : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"}`}
    >
      {icon}
      {label}
      {badge && <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-warn)]" />}
    </button>
  );

  return (
    <SolanaCompileContext.Provider value={ctx}>
      <ReactFlowProvider>
        <div className="flex h-[100dvh] w-full overflow-hidden">
          <NodePalette
            mobileOpen={paletteMobileOpen}
            onCloseMobile={() => setPaletteMobileOpen(false)}
            collapsed={paletteCollapsed}
            onToggleCollapsed={() => setPaletteCollapsed((c) => !c)}
          />
          <div className="flex-1 flex flex-col min-w-0">
            <GuideBanner />
            <TopBar onOpenPalette={() => setPaletteMobileOpen(true)} onOpenAssistant={() => {}} />
            <div className="h-10 shrink-0 flex items-center gap-1 px-3 sm:px-5 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              {tab("canvas", "Canvas", <Workflow size={12} />)}
              {tab("code", "Code", <FileCode2 size={12} />, hasIssue)}
              {tab("deploy", "Deploy", <Rocket size={12} />)}
              {tab("inspect", "Inspect", <Search size={12} />)}
              {tab("tools", "Tools", <Wrench size={12} />)}
              {tab("wallet", "Wallet & costs", <Wallet size={12} />)}
            </div>
            <div className="relative flex-1 min-h-0" data-tour="canvas">
              {view === "canvas" && (
                <>
                  <FlowCanvas />
                  {nodes.length === 0 && <EmptyState />}
                </>
              )}
              {view === "code" && <SolanaCodeView result={result} />}
              {view === "deploy" && <SolanaDeployPanel result={result} programNodeId={programNodeId} />}
              {view === "inspect" && <SolanaInspect result={result} />}
              {view === "tools" && <SolanaTools result={result} />}
              {view === "wallet" && (
                <div className="h-full overflow-y-auto thin-scroll">
                  <SolanaWalletTools />
                </div>
              )}
            </div>
          </div>
        </div>
        <SolanaImportDialog onImported={() => setView("canvas")} />
      </ReactFlowProvider>
    </SolanaCompileContext.Provider>
  );
}
