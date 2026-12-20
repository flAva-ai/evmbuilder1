"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { useReactFlow } from "reactflow";
import { AlertTriangle, CheckCircle2, FileUp, Loader2, ShieldCheck, Trash2, X, XCircle } from "lucide-react";
import { importAnchor, type SolanaImportResult } from "@/lib/solana/anchor-import";
import { compileToAnchor } from "@/lib/solana/anchor-compiler";
import { MAX_IMPORT_BYTES, looksLikeAnchor, verifyImport, type ImportVerification } from "@/lib/solana/import-verify";
import { SOLANA_IMPORT_EXAMPLES } from "@/lib/solana/import-examples";
import { useFlowStore } from "@/lib/flow-store";
import { autoLayout } from "@/lib/templates";
import type { SolInstructionNodeData, SolAccountNodeData } from "@/types/solana";

/** Open state and draft text live here so a stray close, or a paste/drop from elsewhere, never loses work. */
interface S {
  open: boolean;
  source: string;
  fileName: string | null;
  openDialog: (prefill?: { source?: string; fileName?: string | null }) => void;
  closeDialog: () => void;
  setSource: (source: string, fileName?: string | null) => void;
  clearDraft: () => void;
}
export const useSolanaImportStore = create<S>((set) => ({
  open: false,
  source: "",
  fileName: null,
  openDialog: (prefill) =>
    set((s) => ({
      open: true,
      source: prefill?.source !== undefined ? prefill.source : s.source,
      fileName: prefill?.source !== undefined ? (prefill.fileName ?? null) : s.fileName,
    })),
  closeDialog: () => set({ open: false }),
  setSource: (source, fileName) => set((s) => ({ source, fileName: fileName === undefined ? s.fileName : fileName })),
  clearDraft: () => set({ source: "", fileName: null }),
}));

const LINE_HEIGHT = 19;
const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

async function readRustFile(files: FileList | File[]): Promise<{ source: string; fileName: string; note?: string } | { error: string }> {
  const list = Array.from(files);
  if (!list.length) return { error: "No file was received." };
  const pick = list.find((f) => /^lib\.rs$/i.test(f.name)) ?? list.find((f) => /\.rs$/i.test(f.name)) ?? list[0];
  if (!/\.(rs|txt)$/i.test(pick.name) && pick.type && !pick.type.startsWith("text/")) {
    return { error: `“${pick.name}” doesn’t look like a Rust file. Import expects the program’s lib.rs.` };
  }
  if (pick.size > MAX_IMPORT_BYTES) return { error: `“${pick.name}” is too large to import.` };
  return {
    source: await pick.text(),
    fileName: pick.name,
    note: list.length > 1 ? `Only ${pick.name} was used. If your program is split across several files, paste them into lib.rs first.` : undefined,
  };
}

type Verify = { source: string; result: ImportVerification };

export function SolanaImportDialog({ onImported }: { onImported: () => void }) {
  const open = useSolanaImportStore((s) => s.open);
  const source = useSolanaImportStore((s) => s.source);
  const fileName = useSolanaImportStore((s) => s.fileName);
  const openDialog = useSolanaImportStore((s) => s.openDialog);
  const closeDialog = useSolanaImportStore((s) => s.closeDialog);
  const setSource = useSolanaImportStore((s) => s.setSource);
  const clearDraft = useSolanaImportStore((s) => s.clearDraft);

  const importFlow = useFlowStore((s) => s.importFlow);
  const settleLayout = useFlowStore((s) => s.settleLayout);
  const canvasNodeCount = useFlowStore((s) => s.nodes.length);
  const hasCanvas = canvasNodeCount > 0;
  const { fitView } = useReactFlow();

  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const typingRef = useRef(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const [parsed, setParsed] = useState<{ source: string; result: SolanaImportResult } | null>(null);
  const [verify, setVerify] = useState<Verify | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [modeChoice, setModeChoice] = useState<"replace" | "append" | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [pane, setPane] = useState<"source" | "preview">("source");
  const [notice, setNotice] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const trimmed = source.trim();
  const tooLarge = source.length > MAX_IMPORT_BYTES;
  const mode: "replace" | "append" = hasCanvas ? (modeChoice ?? "append") : "replace";
  const status = !trimmed ? "empty" : tooLarge ? "too-large" : parsed ? "done" : "parsing";
  const result = status === "done" ? (parsed?.result ?? null) : null;
  const stale = status === "done" && parsed?.source !== source;
  const canImport = !!result && !result.error && result.nodes.length > 0 && !stale;
  const verifyCurrent = verify && verify.source === source ? verify.result : null;

  // What the imported nodes would generate, for sizes and any "needs your input" notes in the preview.
  const compiled = useMemo(() => (result && !result.error ? compileToAnchor(result.nodes, result.edges) : null), [result]);

  /* live preview: typing is debounced, programmatic loads (examples, files, paste) parse at once */
  useEffect(() => {
    if (!open || !trimmed || tooLarge) return;
    let cancelled = false;
    const delay = typingRef.current ? (source.length > 40_000 ? 600 : 250) : 0;
    const timer = setTimeout(() => {
      let res: SolanaImportResult;
      try {
        res = importAnchor(source);
      } catch (err) {
        res = { nodes: [], edges: [], report: [], error: err instanceof Error ? `Couldn’t read that source: ${err.message}` : "Couldn’t read that source." };
      }
      if (!cancelled) setParsed({ source, result: res });
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, source, trimmed, tooLarge]);

  /* focus management */
  useEffect(() => {
    if (!open) return;
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const fine = window.matchMedia?.("(pointer: fine)").matches;
    const t = setTimeout(() => (fine ? textareaRef.current?.focus() : panelRef.current?.focus()), 30);
    return () => {
      clearTimeout(t);
      const el = returnFocusRef.current;
      if (el && document.contains(el)) el.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => e.key === "Escape" && useSolanaImportStore.getState().closeDialog();
    document.addEventListener("keydown", onEsc);
    return () => document.removeEventListener("keydown", onEsc);
  }, [open]);

  /* paste Rust anywhere in the app, or drop a .rs file anywhere */
  const loadFiles = useCallback(
    async (files: FileList | File[]) => {
      const res = await readRustFile(files);
      if ("error" in res) {
        setNotice(res.error);
        openDialog();
        return;
      }
      typingRef.current = false;
      setNotice(res.note ?? null);
      openDialog({ source: res.source, fileName: res.fileName });
    },
    [openDialog],
  );

  useEffect(() => {
    let depth = 0;
    const onPaste = (e: ClipboardEvent) => {
      if (useSolanaImportStore.getState().open) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (!looksLikeAnchor(text)) return;
      e.preventDefault();
      typingRef.current = false;
      setNotice(null);
      openDialog({ source: text, fileName: null });
    };
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth += 1;
      setDragActive(true);
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragActive(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragActive(false);
      if (e.dataTransfer?.files?.length) void loadFiles(e.dataTransfer.files);
    };
    window.addEventListener("paste", onPaste);
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [openDialog, loadFiles]);

  function changeSource(next: string, name: string | null | undefined, typing: boolean) {
    typingRef.current = typing;
    setConfirmReplace(false);
    setSource(next, name);
  }

  function handleVerify() {
    if (!result || result.error) return;
    const forSource = source;
    setVerifying(true);
    // Let the spinner paint first; the check itself runs in a few milliseconds.
    setTimeout(() => {
      try {
        setVerify({ source: forSource, result: verifyImport(forSource, result.nodes, result.edges) });
      } finally {
        setVerifying(false);
      }
    }, 20);
  }

  function handleImport() {
    if (!canImport) return;
    if (mode === "replace" && hasCanvas && !confirmReplace) {
      setConfirmReplace(true);
      return;
    }
    // Parse again rather than reuse the preview: node ids must be unique per import.
    const fresh = importAnchor(source);
    if (fresh.error || !fresh.nodes.length) return;
    const laid = autoLayout(fresh.nodes, fresh.edges);
    const ids = importFlow({ nodes: laid, edges: fresh.edges }, mode);
    clearDraft();
    setParsed(null);
    setVerify(null);
    setNotice(null);
    setConfirmReplace(false);
    closeDialog();
    onImported();
    void settleLayout(ids).then(() => fitView({ padding: 0.12, duration: 500 }));
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      handleImport();
      return;
    }
    if (e.key === "Tab" && panelRef.current) {
      const f = Array.from(panelRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])')).filter((el) => el.offsetParent !== null);
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panelRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  const lineCount = useMemo(() => (source ? source.split("\n").length : 0), [source]);
  const importLabel = mode === "replace" && hasCanvas ? (confirmReplace ? `Confirm: replace ${canvasNodeCount} node${canvasNodeCount === 1 ? "" : "s"}` : "Replace canvas") : mode === "append" && hasCanvas ? "Add to canvas" : "Import to canvas";

  const btn = "flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] hover:border-[var(--border-strong)] disabled:opacity-40";

  return (
    <>
      {dragActive && (
        <div aria-hidden className="fixed inset-0 z-[90] pointer-events-none flex items-center justify-center bg-[var(--bg-void)]/80 backdrop-blur-[2px]">
          <div className="rounded-2xl border-2 border-dashed border-[var(--accent-signal)] px-10 py-8 text-center">
            <FileUp size={26} className="mx-auto mb-2 text-[var(--accent-signal)]" />
            <p className="text-[14px] font-medium text-[var(--text-primary)]">Drop a lib.rs file to import it</p>
            <p className="text-[12px] text-[var(--text-tertiary)] mt-1">It becomes nodes on your canvas</p>
          </div>
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-[80] flex items-stretch sm:items-center justify-center sm:p-4 lg:p-6 bg-black/65 backdrop-blur-sm" onKeyDown={onKeyDown}>
          <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descId} tabIndex={-1} className="relative flex flex-col w-full sm:max-w-6xl h-full sm:h-[min(90dvh,860px)] bg-[var(--bg-surface)] sm:rounded-2xl border-0 sm:border border-[var(--border-hairline)] shadow-[0_24px_64px_-12px_var(--shadow-pop)] outline-none overflow-hidden">
            <div className="shrink-0 flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-[var(--border-hairline)]">
              <div className="min-w-0">
                <h2 id={titleId} className="text-[14.5px] font-semibold text-[var(--text-primary)]">Import Anchor program</h2>
                <p id={descId} className="text-[11.5px] text-[var(--text-tertiary)] mt-0.5 leading-snug">
                  Paste or upload your program&apos;s lib.rs and it becomes nodes you can edit. Instruction bodies come through exactly as written; anything the nodes can&apos;t express is kept as Custom Rust.
                </p>
              </div>
              <button type="button" onClick={closeDialog} aria-label="Close" className="shrink-0 flex items-center justify-center w-8 h-8 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]">
                <X size={14} />
              </button>
            </div>

            <div className="lg:hidden shrink-0 flex gap-1 px-4 pt-2.5">
              {(["source", "preview"] as const).map((p) => (
                <button key={p} type="button" onClick={() => setPane(p)} aria-pressed={pane === p} className={`flex-1 text-[11.5px] font-medium px-3 py-1.5 rounded-md transition-colors ${pane === p ? "bg-[var(--bg-raised)] text-[var(--text-primary)]" : "text-[var(--text-tertiary)]"}`}>
                  {p === "source" ? "Rust" : "Nodes"}
                  {p === "preview" && result && !result.error ? ` (${result.nodes.length})` : ""}
                </button>
              ))}
            </div>

            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 lg:divide-x divide-[var(--border-hairline)]">
              <section className={`${pane === "source" ? "flex" : "hidden"} lg:flex flex-col min-h-0 min-w-0`} aria-label="Rust source">
                <div className="shrink-0 flex items-center gap-2 px-4 sm:px-5 py-2.5 flex-wrap">
                  <label htmlFor={`${titleId}-src`} className="text-[10.5px] uppercase tracking-wide text-[var(--text-tertiary)]">Anchor Rust source</label>
                  {fileName && <span className="text-[11px] font-mono text-[var(--text-secondary)] bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded px-1.5 py-0.5 truncate max-w-[12rem]">{fileName}</span>}
                  <div className="ml-auto flex items-center gap-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".rs,.txt,text/plain"
                      className="sr-only"
                      tabIndex={-1}
                      aria-label="Upload a Rust file"
                      onChange={(e) => {
                        const files = e.target.files;
                        if (files?.length) void loadFiles(files);
                        e.target.value = "";
                      }}
                    />
                    <button type="button" onClick={() => fileInputRef.current?.click()} className={btn}>
                      <FileUp size={12} />
                      Upload .rs
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        changeSource("", null, false);
                        setParsed(null);
                        setNotice(null);
                        textareaRef.current?.focus();
                      }}
                      disabled={!source}
                      aria-label="Clear source"
                      className={btn}
                    >
                      <Trash2 size={12} />
                      <span className="hidden sm:inline">Clear</span>
                    </button>
                  </div>
                </div>

                <div className="shrink-0 flex items-center gap-1.5 px-4 sm:px-5 pb-2.5 overflow-x-auto thin-scroll">
                  <span className="text-[11px] text-[var(--text-tertiary)] shrink-0">Try an example:</span>
                  {SOLANA_IMPORT_EXAMPLES.map((ex) => (
                    <button
                      key={ex.key}
                      type="button"
                      title={ex.blurb}
                      onClick={() => {
                        setNotice(null);
                        changeSource(ex.code, `${ex.key}.rs`, false);
                      }}
                      className="shrink-0 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2.5 py-1 rounded-full border border-[var(--border-hairline)] hover:border-[var(--border-strong)] bg-[var(--bg-raised)]"
                    >
                      {ex.title}
                    </button>
                  ))}
                </div>

                {notice && (
                  <div role="status" className="shrink-0 mx-4 sm:mx-5 mb-2.5 flex items-start gap-2 rounded-md border border-[var(--accent-warn)]/40 bg-[var(--accent-warn)]/10 px-3 py-2 text-[11.5px] text-[var(--text-secondary)] leading-snug">
                    <AlertTriangle size={13} className="text-[var(--accent-warn)] mt-0.5 shrink-0" />
                    <span className="flex-1">{notice}</span>
                    <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)} className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
                      <X size={12} />
                    </button>
                  </div>
                )}

                <div className="flex-1 min-h-0 px-4 sm:px-5 pb-3">
                  <textarea
                    id={`${titleId}-src`}
                    ref={textareaRef}
                    value={source}
                    onChange={(e) => changeSource(e.target.value, undefined, true)}
                    placeholder={'use anchor_lang::prelude::*;\n\ndeclare_id!("…");\n\n#[program]\npub mod my_program {\n    // paste your lib.rs here\n}'}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    autoComplete="off"
                    wrap="off"
                    style={{ lineHeight: `${LINE_HEIGHT}px`, tabSize: 4 }}
                    className="nodrag w-full h-full min-h-[200px] resize-none whitespace-pre overflow-auto thin-scroll font-mono text-[12.5px] text-[var(--text-secondary)] placeholder:text-[var(--text-tertiary)]/70 bg-[var(--bg-void)] rounded-lg border border-[var(--border-hairline)] focus:border-[var(--border-strong)] outline-none p-3"
                  />
                  <div className="flex items-center justify-between mt-1.5 text-[10.5px] text-[var(--text-tertiary)]">
                    <span>{lineCount > 0 ? `${lineCount.toLocaleString()} line${lineCount === 1 ? "" : "s"} · ${(source.length / 1024).toFixed(1)} KB` : "Tip: you can also paste Rust anywhere on the canvas, or drop a lib.rs file onto the window."}</span>
                    <span className="hidden sm:inline">Ctrl/⌘ + Enter to import</span>
                  </div>
                </div>
              </section>

              <section className={`${pane === "preview" ? "flex" : "hidden"} lg:flex flex-col min-h-0 min-w-0 bg-[var(--bg-surface)]`} aria-label="Import preview" aria-live="polite">
                <div className={`flex-1 min-h-0 overflow-y-auto thin-scroll transition-opacity ${stale ? "opacity-60" : ""}`}>
                  <Preview status={status} result={result} compiled={compiled} />
                  {result && !result.error && result.nodes.length > 0 && (
                    <div className="px-4 sm:px-5 pb-5">
                      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-3.5">
                        <div className="flex items-start gap-3">
                          <ShieldCheck size={16} className="text-[var(--accent-signal)] mt-0.5 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">Check that nothing was lost</div>
                            <p className="text-[11.5px] text-[var(--text-tertiary)] leading-relaxed mt-0.5">
                              Reads your Rust a second, independent way and compares every instruction, account, event and error code with the nodes, then re-imports the generated code to confirm it round-trips. This is not a compile: run <span className="font-mono">anchor build</span> for that.
                            </p>
                            <button type="button" onClick={handleVerify} disabled={verifying || stale} className="mt-2.5 flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-primary)] px-3 py-1.5 rounded-md border border-[var(--border-strong)] hover:bg-[var(--bg-void)] disabled:opacity-50">
                              {verifying ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} />}
                              {verifying ? "Checking…" : verifyCurrent ? "Check again" : "Check import"}
                            </button>
                            {verifyCurrent && <Outcome v={verifyCurrent} />}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            </div>

            <div className="shrink-0 flex flex-col sm:flex-row sm:items-center gap-3 px-4 sm:px-5 py-3 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              <div className="flex-1 min-w-0">
                {hasCanvas ? (
                  <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <legend className="sr-only">Where to put the imported nodes</legend>
                    {([["append", "Add below what’s on the canvas"], ["replace", `Replace the canvas (${canvasNodeCount} node${canvasNodeCount === 1 ? "" : "s"})`]] as const).map(([value, label]) => (
                      <label key={value} className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-secondary)] cursor-pointer">
                        <input
                          type="radio"
                          name={`${titleId}-mode`}
                          value={value}
                          checked={mode === value}
                          onChange={() => {
                            setModeChoice(value);
                            setConfirmReplace(false);
                          }}
                          className="accent-[var(--accent-signal)]"
                        />
                        {label}
                      </label>
                    ))}
                  </fieldset>
                ) : (
                  <p className="text-[11.5px] text-[var(--text-tertiary)]">Imports run entirely in your browser. Nothing is uploaded.</p>
                )}
              </div>
              <div className="flex items-center gap-2 justify-end">
                <button type="button" onClick={closeDialog} className="text-[12px] font-medium px-3.5 py-2 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]">
                  Cancel
                </button>
                <button type="button" onClick={handleImport} disabled={!canImport} className={`text-[12px] font-medium px-4 py-2 rounded-md text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${confirmReplace ? "bg-[var(--accent-critical)] hover:opacity-90" : "bg-[var(--accent-avax)] hover:bg-[var(--accent-avax)]/85"}`}>
                  {importLabel}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Preview({ status, result, compiled }: { status: string; result: SolanaImportResult | null; compiled: ReturnType<typeof compileToAnchor> | null }) {
  const shell = "px-4 sm:px-5 py-4";
  if (status === "empty") return <div className={`${shell} text-[12px] text-[var(--text-tertiary)] leading-relaxed`}>Paste Rust on the left, or try an example. The nodes it becomes show up here as you type.</div>;
  if (status === "too-large") return <div className={`${shell} text-[12px] text-[var(--danger-text)]`}>That source is too large to import (limit {(MAX_IMPORT_BYTES / 1_000_000).toFixed(0)} MB).</div>;
  if (!result) return <div className={`${shell} flex items-center gap-2 text-[12px] text-[var(--text-tertiary)]`}><Loader2 size={13} className="animate-spin" />Reading…</div>;
  if (result.error) {
    return (
      <div className={shell} data-testid="solana-import-error">
        <div className="flex items-start gap-1.5 text-[12.5px] font-medium text-[var(--danger-text)]"><XCircle size={14} className="mt-px shrink-0" />Can&apos;t import this yet</div>
        <p role="alert" className="mt-1.5 text-[12px] text-[var(--text-secondary)] leading-relaxed">{result.error}</p>
      </div>
    );
  }
  const of = (t: string) => result.nodes.filter((n) => n.type === t);
  const prog = of("sol-program")[0]?.data as { name?: string; programId?: string } | undefined;
  const sizes = compiled?.accountSizes ?? {};
  const row = "flex items-baseline gap-2 text-[11.5px] rounded-md border border-[var(--border-hairline)] bg-[var(--bg-void)] px-2.5 py-1.5";
  const group = (title: string, count: number, children: React.ReactNode) =>
    count > 0 && (
      <div className="mt-3">
        <div className="text-[10.5px] uppercase tracking-wide text-[var(--text-tertiary)] mb-1">{title} ({count})</div>
        <ul className="space-y-1">{children}</ul>
      </div>
    );
  const needs = compiled?.errors ?? [];
  return (
    <div className={shell} data-testid="solana-import-preview">
      <div className="flex items-start gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
        <CheckCircle2 size={14} className="mt-px shrink-0 text-[var(--accent-signal)]" />
        <span>
          Found program <span className="font-mono">{prog?.name}</span>
          <span className="text-[var(--text-tertiary)] font-normal"> · {result.nodes.length} nodes</span>
        </span>
      </div>
      {group("Instructions", of("sol-instruction").length, of("sol-instruction").map((n) => {
        const d = n.data as unknown as SolInstructionNodeData;
        return (
          <li key={n.id} className={row}>
            <span className="font-mono text-[var(--text-primary)] truncate">{d.name}</span>
            <span className="text-[var(--text-tertiary)] truncate">({d.args.map((a) => `${a.name}: ${a.type}`).join(", ")})</span>
            <span className="ml-auto shrink-0 text-[10.5px] text-[var(--text-tertiary)]">{d.accounts.length} account{d.accounts.length === 1 ? "" : "s"}</span>
          </li>
        );
      }))}
      {group("Accounts", of("sol-account").length, of("sol-account").map((n) => {
        const d = n.data as unknown as SolAccountNodeData;
        return (
          <li key={n.id} className={row}>
            <span className="font-mono text-[var(--text-primary)] truncate">{d.name}</span>
            <span className="text-[var(--text-tertiary)]">{d.fields.length} field{d.fields.length === 1 ? "" : "s"}</span>
            {sizes[d.name] ? <span className="ml-auto shrink-0 text-[10.5px] text-[var(--text-tertiary)]">{sizes[d.name]} bytes</span> : null}
          </li>
        );
      }))}
      {group("Types", of("sol-type").length, of("sol-type").map((n) => <li key={n.id} className={row}><span className="font-mono text-[var(--text-primary)]">{(n.data as { name: string }).name}</span></li>))}
      {group("Events", of("sol-event").length, of("sol-event").map((n) => <li key={n.id} className={row}><span className="font-mono text-[var(--text-primary)]">{(n.data as { name: string }).name}</span></li>))}
      {group("Error codes", of("sol-error").length, of("sol-error").map((n) => {
        const d = n.data as { name: string; variants: unknown[] };
        return <li key={n.id} className={row}><span className="font-mono text-[var(--text-primary)]">{d.name}</span><span className="text-[var(--text-tertiary)]">{d.variants.length} variant{d.variants.length === 1 ? "" : "s"}</span></li>;
      }))}
      {group("Kept as Custom Rust", of("sol-custom").length, of("sol-custom").map((n) => <li key={n.id} className={row}><span className="text-[var(--text-secondary)]">Copied exactly, not edited by the nodes</span></li>))}
      {result.report.length > 0 && (
        <div className="mt-3 rounded-md border border-[var(--accent-warn)]/40 bg-[var(--accent-warn)]/10 px-3 py-2">
          <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--accent-warn)]"><AlertTriangle size={12} />Worth a look</div>
          <ul className="mt-1 list-disc pl-4 space-y-0.5 text-[11.5px] text-[var(--text-secondary)] leading-snug">{result.report.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </div>
      )}
      {needs.length > 0 && (
        <div className="mt-3 rounded-md border border-[var(--border-hairline)] px-3 py-2" data-testid="solana-import-needs">
          <div className="text-[11.5px] font-medium text-[var(--text-primary)]">Needs your input after importing</div>
          <ul className="mt-1 list-disc pl-4 space-y-0.5 text-[11.5px] text-[var(--text-secondary)] leading-snug">{needs.slice(0, 5).map((r, i) => <li key={i}>{r}</li>)}</ul>
          <p className="mt-1 text-[10.5px] text-[var(--text-tertiary)]">These are marked on the nodes. The canvas keeps working while you fix them.</p>
        </div>
      )}
    </div>
  );
}

function Outcome({ v }: { v: ImportVerification }) {
  const ok = v.verdict === "verified";
  return (
    <div className="mt-3 space-y-2" data-testid="solana-import-verify">
      <div className={`flex items-start gap-1.5 text-[12px] font-medium ${ok ? "text-[var(--accent-signal)]" : "text-[var(--accent-warn)]"}`}>
        {ok ? <CheckCircle2 size={14} className="mt-px shrink-0" /> : <XCircle size={14} className="mt-px shrink-0" />}
        <span>{ok ? "Nothing was lost: everything in your source is in the nodes." : "Differences found between your source and the nodes."}</span>
      </div>
      <ul className="space-y-1">
        {v.checks.map((c, i) => (
          <li key={i} className="flex items-start gap-2 text-[11px] rounded-md border border-[var(--border-hairline)] bg-[var(--bg-void)] px-2 py-1">
            <span className={c.ok ? "text-[var(--accent-signal)]" : "text-[var(--accent-warn)]"}>{c.ok ? "✓" : "✗"}</span>
            <span className="min-w-0">
              <span className="text-[var(--text-secondary)]">{c.label}</span>
              {c.detail && <span className="block text-[10.5px] text-[var(--text-tertiary)] break-words">{c.detail}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
