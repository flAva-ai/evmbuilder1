"use client";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useFrontendFlowStore } from "@/lib/frontend/store";
import { compileToFiles } from "@/lib/frontend/compiler";
import type { CompiledFrontend, Diagnostics } from "@/types/frontend";

export type SyntaxStatus = "idle" | "checking" | "ok" | "errors" | "unavailable";
export interface SyntaxIssue { line: number; column: number; message: string }

interface Ctx {
  compiled: CompiledFrontend;
  /** path → issues from the TypeScript parser */
  syntax: Record<string, SyntaxIssue[]>;
  status: SyntaxStatus;
  /** compiler problems + syntax problems, per node */
  byNode: Record<string, Diagnostics>;
}

const EMPTY_COMPILED: CompiledFrontend = { files: {}, fileNode: {}, errors: [], warnings: [], byNode: {} };
const CompileContext = createContext<Ctx>({ compiled: EMPTY_COMPILED, syntax: {}, status: "idle", byNode: {} });

/** Compiles the canvas once for everything on screen and runs the TypeScript syntax check. */
export function CompileProvider({ children }: { children: ReactNode }) {
  const nodes = useFrontendFlowStore((s) => s.nodes);
  const edges = useFrontendFlowStore((s) => s.edges);
  const compiled = useMemo(() => compileToFiles(nodes, edges), [nodes, edges]);

  const [checked, setChecked] = useState<{ key: string; results: Record<string, SyntaxIssue[]> | null } | null>(null);

  const key = useMemo(() => JSON.stringify(compiled.files), [compiled.files]);
  const hasFiles = Object.keys(compiled.files).length > 0;
  useEffect(() => {
    if (!hasFiles) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/frontend-check", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ files: compiled.files }),
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { results: Record<string, SyntaxIssue[]> };
        setChecked({ key, results: data.results });
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setChecked({ key, results: null });
      }
    }, 450);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [key, hasFiles, compiled.files]);

  const current = checked && checked.key === key ? checked : null;
  const syntax = useMemo(() => current?.results ?? {}, [current]);
  const status: SyntaxStatus = !hasFiles ? "idle"
    : !current ? "checking"
    : current.results === null ? "unavailable"
    : Object.keys(current.results).length ? "errors" : "ok";

  const byNode = useMemo(() => {
    const out: Record<string, Diagnostics> = {};
    for (const [id, d] of Object.entries(compiled.byNode)) out[id] = { errors: [...d.errors], warnings: [...d.warnings] };
    if (status === "errors") {
      for (const [path, issues] of Object.entries(syntax)) {
        const id = compiled.fileNode[path];
        if (!id || !out[id]) continue;
        const i = issues[0];
        out[id].errors.push(`TypeScript: ${i.message} (${path}:${i.line}:${i.column})`);
      }
    }
    return out;
  }, [compiled, syntax, status]);

  const value = useMemo(() => ({ compiled, syntax, status, byNode }), [compiled, syntax, status, byNode]);
  return <CompileContext.Provider value={value}>{children}</CompileContext.Provider>;
}

export const useCompile = () => useContext(CompileContext);

const NONE: Diagnostics = { errors: [], warnings: [] };
export function useDiagnostics(id: string): Diagnostics {
  return useContext(CompileContext).byNode[id] ?? NONE;
}
