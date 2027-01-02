"use client";

import { useState } from "react";
import Link from "next/link";
import { ReactFlowProvider } from "reactflow";
import { Sparkles, Trash2, GitBranch, X } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { GithubExport } from "@/components/tools/GithubExport";
import { CompileProvider, useCompile } from "./diagnostics";
import { FrontendPalette } from "./FrontendPalette";
import { FrontendCanvas } from "./FrontendCanvas";
import { FrontendCodePanel } from "./FrontendCodePanel";
import { useFrontendFlowStore } from "@/lib/frontend/store";
import { FRONTEND_APP_CI, frontendProjectFiles } from "@/lib/frontend/project";
import { FeedbackLink } from "@/components/FeedbackDialog";

const BTN = "flex items-center gap-1.5 text-[11.5px] font-medium px-2.5 sm:px-3 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors";

function Header({ view, setView }: { view: "canvas" | "code"; setView: (v: "canvas" | "code") => void }) {
  const nodes = useFrontendFlowStore((s) => s.nodes);
  const clear = useFrontendFlowStore((s) => s.clear);
  const loadStarter = useFrontendFlowStore((s) => s.loadStarter);
  const { compiled, status } = useCompile();
  const [push, setPush] = useState(false);
  const fileCount = Object.keys(compiled.files).length;
  const blocked = compiled.errors.length > 0 || status === "errors";

  return (
    <>
      <header className="flex items-center gap-2 px-3 sm:px-4 h-12 shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <Link href="/" className="text-[13px] font-medium text-[var(--text-primary)] hover:opacity-80" data-testid="frontend-home">Flava</Link>
        <span className="text-[var(--text-tertiary)]">/</span>
        <span className="text-[13px] font-medium">Frontend builder</span>
        <span className="hidden sm:inline text-[11px] text-[var(--text-tertiary)] ml-1" data-testid="node-count">
          {nodes.length} node{nodes.length !== 1 ? "s" : ""} · {fileCount} file{fileCount !== 1 ? "s" : ""}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <button type="button" className={BTN} onClick={() => { if (!nodes.length || confirm("Replace the canvas with the example?")) loadStarter(); }} data-testid="topbar-starter">
            <Sparkles size={12} /><span className="hidden sm:inline">Example</span>
          </button>
          <button type="button" className={BTN} disabled={nodes.length === 0} onClick={() => { if (confirm("Clear the canvas?")) clear(); }} data-testid="topbar-clear">
            <Trash2 size={12} /><span className="hidden sm:inline">Clear</span>
          </button>
          <button type="button" className={`${BTN} lg:hidden`} onClick={() => setView(view === "code" ? "canvas" : "code")} data-testid="view-toggle">{view === "code" ? "Canvas" : "Code"}</button>
          <a href="/guide" className="hidden md:inline-flex text-[11.5px] font-medium px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">Guide</a>
          <FeedbackLink className="hidden lg:inline-flex text-[11.5px] font-medium px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]" />
          <ThemeToggle />
          <button type="button" className="flex items-center gap-1.5 text-[12px] font-medium px-3 py-1.5 rounded-md bg-[var(--accent-avax)] text-white hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed" disabled={fileCount === 0} onClick={() => setPush(true)} data-testid="push-open">
            <GitBranch size={12} /><span className="hidden sm:inline">Push to GitHub</span>
          </button>
        </div>
      </header>

      {push && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Push to GitHub">
          <div className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-medium">Push the app to GitHub</h2>
              <button type="button" onClick={() => setPush(false)} aria-label="Close" className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"><X size={15} /></button>
            </div>
            {blocked ? (
              <p className="text-[12px] text-[var(--accent-critical)]" data-testid="push-blocked">Fix the errors shown on the nodes before pushing.</p>
            ) : (
              <GithubExport
                source={{
                  defaultRepo: "my-next-app",
                  hasFrontend: true,
                  frontendLabel: "Add package.json, tsconfig.json, next.config.ts and .gitignore (turn off when adding to a repository that already has them)",
                  ciLabel: "typecheck and build on every push",
                  build: async ({ frontend, ci }) => {
                    const files = frontendProjectFiles(compiled.files, "my-next-app", frontend);
                    if (ci) files.push({ path: ".github/workflows/ci.yml", content: FRONTEND_APP_CI });
                    return files;
                  },
                }}
              />
            )}
          </div>
        </div>
      )}
    </>
  );
}

export function FrontendWorkspace() {
  const [view, setView] = useState<"canvas" | "code">("canvas");
  return (
    <ReactFlowProvider>
      <CompileProvider>
        <div className="flex flex-col h-[100dvh] w-full overflow-hidden bg-[var(--bg-void)] text-[var(--text-primary)]">
          <Header view={view} setView={setView} />
          <div className="flex flex-1 min-h-0 flex-col lg:flex-row">
            <div className={view === "code" ? "hidden lg:contents" : "contents"}><FrontendPalette /></div>
            <FrontendCanvas hidden={view === "code"} />
            <FrontendCodePanel mobileOpen={view === "code"} />
          </div>
        </div>
      </CompileProvider>
    </ReactFlowProvider>
  );
}
