"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useReactFlow } from "reactflow";
import {
  AlertTriangle,
  CheckCircle2,
  FileUp,
  Loader2,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { useFlowStore } from "@/lib/flow-store";
import { MAX_IMPORT_BYTES, looksLikeSolidity, useImportStore } from "@/lib/import-store";
import { IMPORT_EXAMPLES } from "@/lib/import-examples";
import { compileToSolidity } from "@/lib/compiler";
import { SOLC_VERSION } from "@/lib/solc-version";
import type { ImportResult } from "@/lib/solidity-import";
import type { VerifyResult } from "@/lib/solc-server";
import { ImportPreview, type PreviewStatus } from "./ImportPreview";
import { guardedFetch } from "@/lib/api-client";

/* The parser is a few hundred KB, so it is only fetched the first time someone imports. */
type ImporterModule = typeof import("@/lib/solidity-import");
let importerPromise: Promise<ImporterModule> | null = null;
function loadImporter(): Promise<ImporterModule> {
  if (!importerPromise) {
    importerPromise = import("@/lib/solidity-import").catch((err) => {
      importerPromise = null; // allow a retry after a network hiccup
      throw err;
    });
  }
  return importerPromise;
}

const LINE_HEIGHT = 20;

const EMPTY_STATS = {
  contracts: 0,
  variables: 0,
  mappings: 0,
  structs: 0,
  events: 0,
  modifiers: 0,
  functions: 0,
  custom: 0,
};

function failedResult(message: string): ImportResult {
  return {
    ok: false,
    nodes: [],
    edges: [],
    diagnostics: [{ level: "error", message }],
    stats: { ...EMPTY_STATS },
    contracts: [],
  };
}

type VerifyState =
  | { source: string; state: "running" }
  | { source: string; state: "done"; data: VerifyResult }
  | { source: string; state: "error"; message: string };

function hasFiles(e: DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes("Files");
}

async function readSolidityFile(
  files: FileList | File[]
): Promise<{ source: string; fileName: string; note?: string } | { error: string }> {
  const list = Array.from(files);
  if (list.length === 0) return { error: "No file was received." };
  const pick = list.find((f) => /\.sol$/i.test(f.name)) ?? list[0];
  if (!/\.(sol|txt)$/i.test(pick.name) && pick.type && !pick.type.startsWith("text/")) {
    return { error: `“${pick.name}” doesn’t look like a Solidity file. Import expects a .sol file.` };
  }
  if (pick.size > MAX_IMPORT_BYTES) {
    return { error: `“${pick.name}” is larger than the 1.5 MB limit.` };
  }
  const solCount = list.filter((f) => /\.sol$/i.test(f.name)).length;
  return {
    source: await pick.text(),
    fileName: pick.name,
    note:
      list.length > 1
        ? solCount > 1
          ? `Only ${pick.name} was used. To bring in several files, flatten them into one first (for example with “hardhat flatten”).`
          : `Only ${pick.name} was used.`
        : undefined,
  };
}

interface ImportDialogProps {
  /** Called after nodes were added, so the app can switch to the canvas. */
  onImported?: () => void;
}

export function ImportDialog({ onImported }: ImportDialogProps) {
  const open = useImportStore((s) => s.open);
  const source = useImportStore((s) => s.source);
  const fileName = useImportStore((s) => s.fileName);
  const openDialog = useImportStore((s) => s.openDialog);
  const closeDialog = useImportStore((s) => s.closeDialog);
  const setSource = useImportStore((s) => s.setSource);
  const clearDraft = useImportStore((s) => s.clearDraft);

  const importFlow = useFlowStore((s) => s.importFlow);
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

  const [parsed, setParsed] = useState<{ source: string; result: ImportResult } | null>(null);
  const [verify, setVerify] = useState<VerifyState | null>(null);
  const [modeChoice, setModeChoice] = useState<"replace" | "append" | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [pane, setPane] = useState<"source" | "preview">("source");
  const [notice, setNotice] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [importing, setImporting] = useState(false);

  const trimmed = source.trim();
  const tooLarge = source.length > MAX_IMPORT_BYTES;
  const mode: "replace" | "append" = hasCanvas ? (modeChoice ?? "append") : "replace";

  const status: PreviewStatus = !trimmed
    ? "empty"
    : tooLarge
      ? "too-large"
      : parsed
        ? "done"
        : "parsing";
  const result = status === "done" ? (parsed?.result ?? null) : null;
  const stale = status === "done" && parsed?.source !== source;
  const canImport = !!result?.ok && !stale && !importing;
  const verifyCurrent = verify && verify.source === source ? verify : null;

  /* ── live preview ─────────────────────────────────────────────────────── */
  useEffect(() => {
    if (!open || !trimmed || tooLarge) return;
    let cancelled = false;
    // Typing is debounced; programmatic loads (examples, files, paste) parse at once.
    const delay = typingRef.current ? (source.length > 40_000 ? 600 : 280) : 0;
    const timer = setTimeout(async () => {
      try {
        const mod = await loadImporter();
        const res = mod.importSolidity(source);
        if (!cancelled) setParsed({ source, result: res });
      } catch (err) {
        if (!cancelled) {
          setParsed({
            source,
            result: failedResult(
              err instanceof Error ? `Couldn’t read that source: ${err.message}` : "Couldn’t read that source."
            ),
          });
        }
      }
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, source, trimmed, tooLarge]);

  /* ── focus management ─────────────────────────────────────────────────── */
  useEffect(() => {
    if (!open) return;
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Only auto-focus the editor where there is no on-screen keyboard to pop up.
    const finePointer = window.matchMedia?.("(pointer: fine)").matches;
    const t = setTimeout(() => {
      if (finePointer) textareaRef.current?.focus();
      else panelRef.current?.focus();
    }, 30);
    return () => {
      clearTimeout(t);
      const el = returnFocusRef.current;
      if (el && document.contains(el)) el.focus();
    };
  }, [open]);

  // Escape closes the dialog even if focus hasn't landed inside it yet.
  useEffect(() => {
    if (!open) return;
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") useImportStore.getState().closeDialog();
    }
    document.addEventListener("keydown", onEsc);
    return () => document.removeEventListener("keydown", onEsc);
  }, [open]);

  /* ── paste / drop anywhere in the app ─────────────────────────────────── */
  const loadFiles = useCallback(
    async (files: FileList | File[]) => {
      const res = await readSolidityFile(files);
      if ("error" in res) {
        setNotice(res.error);
        openDialog();
        return;
      }
      typingRef.current = false;
      setNotice(res.note ?? null);
      openDialog({ source: res.source, fileName: res.fileName });
    },
    [openDialog]
  );

  useEffect(() => {
    let depth = 0;

    function onPaste(e: ClipboardEvent) {
      if (useImportStore.getState().open) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (!looksLikeSolidity(text)) return;
      e.preventDefault();
      typingRef.current = false;
      setNotice(null);
      openDialog({ source: text, fileName: null });
    }
    function onDragEnter(e: DragEvent) {
      if (!hasFiles(e)) return;
      depth += 1;
      setDragActive(true);
    }
    function onDragOver(e: DragEvent) {
      if (!hasFiles(e)) return;
      e.preventDefault(); // without this the browser would open the file instead
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    }
    function onDragLeave(e: DragEvent) {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragActive(false);
    }
    function onDrop(e: DragEvent) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragActive(false);
      if (e.dataTransfer?.files?.length) void loadFiles(e.dataTransfer.files);
    }

    window.addEventListener("paste", onPaste);
    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [openDialog, loadFiles]);

  /* ── actions ──────────────────────────────────────────────────────────── */
  function changeSource(next: string, name: string | null | undefined, typing: boolean) {
    typingRef.current = typing;
    setConfirmReplace(false);
    setSource(next, name);
  }

  function goToLine(line: number, column?: number) {
    setPane("source");
    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      const lines = ta.value.split("\n");
      let start = 0;
      for (let i = 0; i < line - 1 && i < lines.length; i++) start += lines[i].length + 1;
      const text = (lines[line - 1] ?? "").replace(/\r$/, "");
      // Select from the reported column to the end of the line; when the problem is at the
      // very end (a missing ';'), select the whole line instead so it is easy to spot.
      const atEnd = (column ?? 1) - 1 >= text.length;
      const col = atEnd ? text.length - text.trimStart().length : Math.max((column ?? 1) - 1, 0);
      ta.focus();
      ta.setSelectionRange(start + col, start + text.length);
      ta.scrollTop = Math.max(0, (line - 4) * LINE_HEIGHT);
    });
  }

  async function handleVerify() {
    if (!result?.ok) return;
    const forSource = source;
    setVerify({ source: forSource, state: "running" });
    try {
      const mod = await loadImporter();
      const regenerated = compileToSolidity(result.nodes, result.edges);
      if (regenerated.errors.length) {
        setVerify({
          source: forSource,
          state: "error",
          message: `The nodes don’t regenerate valid Solidity yet: ${regenerated.errors[0]}`,
        });
        return;
      }
      const res = await guardedFetch("/api/import-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          original: mod.rewriteOpenZeppelinImports(forSource),
          generated: regenerated.code,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      setVerify({ source: forSource, state: "done", data: data as VerifyResult });
    } catch (e) {
      setVerify({
        source: forSource,
        state: "error",
        message: e instanceof Error ? e.message : "Verification failed",
      });
    }
  }

  async function handleImport() {
    if (!canImport) return;
    if (mode === "replace" && hasCanvas && !confirmReplace) {
      setConfirmReplace(true);
      return;
    }
    setImporting(true);
    try {
      // Parse again rather than reuse the preview: node ids must be unique per import,
      // otherwise adding the same file twice would create duplicate ids.
      const mod = await loadImporter();
      const fresh = mod.importSolidity(source);
      if (!fresh.ok) return;
      const ids = importFlow({ nodes: fresh.nodes, edges: fresh.edges }, mode);
      clearDraft();
      setParsed(null);
      setVerify(null);
      setNotice(null);
      setConfirmReplace(false);
      closeDialog();
      onImported?.();
      // Once React Flow has measured the new nodes, lay them out with their real
      // sizes (so nothing overlaps in any browser), then bring them into view.
      void useFlowStore
        .getState()
        .settleLayout(ids)
        .then(() => fitView({ padding: 0.12, duration: 500 }));
    } finally {
      setImporting(false);
    }
  }

  function handleClose() {
    setConfirmReplace(false);
    closeDialog();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      void handleImport();
      return;
    }
    if (e.key === "Tab" && panelRef.current) {
      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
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
  const importLabel = useMemo(() => {
    if (mode === "replace" && hasCanvas) {
      return confirmReplace
        ? `Confirm — replace ${canvasNodeCount} node${canvasNodeCount === 1 ? "" : "s"}`
        : "Replace canvas";
    }
    if (mode === "append" && hasCanvas) return "Add to canvas";
    return "Import to canvas";
  }, [mode, hasCanvas, confirmReplace, canvasNodeCount]);

  return (
    <>
      {dragActive && (
        <div
          aria-hidden
          className="fixed inset-0 z-[90] pointer-events-none flex items-center justify-center bg-[var(--bg-void)]/80 backdrop-blur-[2px]"
        >
          <div className="rounded-2xl border-2 border-dashed border-[var(--accent-signal)] px-10 py-8 text-center">
            <FileUp size={26} className="mx-auto mb-2 text-[var(--accent-signal)]" />
            <p className="text-[14px] font-medium text-[var(--text-primary)]">Drop a .sol file to import it</p>
            <p className="text-[12px] text-[var(--text-tertiary)] mt-1">It becomes nodes on your canvas</p>
          </div>
        </div>
      )}

      {open && (
        <div
          className="fixed inset-0 z-[80] flex items-stretch sm:items-center justify-center sm:p-4 lg:p-6 bg-black/65 backdrop-blur-sm"
          onKeyDown={onKeyDown}
        >
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descId}
            tabIndex={-1}
            className="relative flex flex-col w-full sm:max-w-6xl h-full sm:h-[min(90dvh,860px)] bg-[var(--bg-surface)] sm:rounded-2xl border-0 sm:border border-[var(--border-hairline)] shadow-[0_24px_64px_-12px_var(--shadow-pop)] outline-none overflow-hidden"
          >
            {/* header */}
            <div className="shrink-0 flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-[var(--border-hairline)]">
              <div className="min-w-0">
                <h2 id={titleId} className="text-[14.5px] font-semibold text-[var(--text-primary)]">
                  Import Solidity
                </h2>
                <p id={descId} className="text-[11.5px] text-[var(--text-tertiary)] mt-0.5 leading-snug">
                  Paste or upload a contract and it becomes nodes you can edit. Function bodies come through
                  exactly as written.
                </p>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close"
                className="shrink-0 flex items-center justify-center w-8 h-8 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              >
                <X size={14} />
              </button>
            </div>

            {/* narrow screens show one pane at a time */}
            <div className="lg:hidden shrink-0 flex gap-1 px-4 pt-2.5">
              {(["source", "preview"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPane(p)}
                  aria-pressed={pane === p}
                  className={`flex-1 text-[11.5px] font-medium px-3 py-1.5 rounded-md capitalize transition-colors ${
                    pane === p
                      ? "bg-[var(--bg-raised)] text-[var(--text-primary)]"
                      : "text-[var(--text-tertiary)]"
                  }`}
                >
                  {p === "source" ? "Solidity" : "Nodes"}
                  {p === "preview" && result?.ok ? ` (${result.nodes.length})` : ""}
                </button>
              ))}
            </div>

            {/* body */}
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 lg:divide-x divide-[var(--border-hairline)]">
              {/* source pane */}
              <section
                className={`${pane === "source" ? "flex" : "hidden"} lg:flex flex-col min-h-0 min-w-0`}
                aria-label="Solidity source"
              >
                <div className="shrink-0 flex items-center gap-2 px-4 sm:px-5 py-2.5 flex-wrap">
                  <label htmlFor={`${titleId}-src`} className="text-[10.5px] uppercase tracking-wide text-[var(--text-tertiary)]">
                    Solidity source
                  </label>
                  {fileName && (
                    <span className="text-[11px] font-mono text-[var(--text-secondary)] bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded px-1.5 py-0.5 truncate max-w-[12rem]">
                      {fileName}
                    </span>
                  )}
                  <div className="ml-auto flex items-center gap-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".sol,.txt,text/plain"
                      className="sr-only"
                      tabIndex={-1}
                      aria-label="Upload a .sol file"
                      onChange={(e) => {
                        const files = e.target.files;
                        if (files?.length) void loadFiles(files);
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] hover:border-[var(--border-strong)]"
                    >
                      <FileUp size={12} />
                      Upload .sol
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
                      className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] hover:border-[var(--border-strong)] disabled:opacity-40"
                    >
                      <Trash2 size={12} />
                      <span className="hidden sm:inline">Clear</span>
                    </button>
                  </div>
                </div>

                {/* examples */}
                <div className="shrink-0 flex items-center gap-1.5 px-4 sm:px-5 pb-2.5 overflow-x-auto thin-scroll">
                  <span className="text-[11px] text-[var(--text-tertiary)] shrink-0">Try an example:</span>
                  {IMPORT_EXAMPLES.map((ex) => (
                    <button
                      key={ex.key}
                      type="button"
                      title={ex.blurb}
                      onClick={() => {
                        setNotice(null);
                        changeSource(ex.code, `${ex.key}.sol`, false);
                      }}
                      className="shrink-0 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2.5 py-1 rounded-full border border-[var(--border-hairline)] hover:border-[var(--border-strong)] bg-[var(--bg-raised)]"
                    >
                      {ex.title}
                    </button>
                  ))}
                </div>

                {notice && (
                  <div
                    role="status"
                    className="shrink-0 mx-4 sm:mx-5 mb-2.5 flex items-start gap-2 rounded-md border border-[var(--accent-warn)]/40 bg-[var(--accent-warn)]/10 px-3 py-2 text-[11.5px] text-[var(--text-secondary)] leading-snug"
                  >
                    <AlertTriangle size={13} className="text-[var(--accent-warn)] mt-0.5 shrink-0" />
                    <span className="flex-1">{notice}</span>
                    <button
                      type="button"
                      aria-label="Dismiss"
                      onClick={() => setNotice(null)}
                      className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                    >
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
                    placeholder={"// SPDX-License-Identifier: MIT\npragma solidity ^0.8.24;\n\ncontract MyContract {\n    // paste your Solidity here\n}"}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    autoComplete="off"
                    wrap="off"
                    style={{ lineHeight: `${LINE_HEIGHT}px`, tabSize: 4 }}
                    className="nodrag w-full h-full min-h-[200px] resize-none whitespace-pre overflow-auto thin-scroll font-mono text-[12.5px] text-[var(--text-secondary)] placeholder:text-[var(--text-tertiary)]/70 bg-[var(--bg-void)] rounded-lg border border-[var(--border-hairline)] focus:border-[var(--border-strong)] outline-none p-3"
                  />
                  <div className="flex items-center justify-between mt-1.5 text-[10.5px] text-[var(--text-tertiary)]">
                    <span>
                      {lineCount > 0
                        ? `${lineCount.toLocaleString()} line${lineCount === 1 ? "" : "s"} · ${(source.length / 1024).toFixed(1)} KB`
                        : "Tip: you can also paste anywhere on the canvas, or drop a .sol file onto the window."}
                    </span>
                    <span className="hidden sm:inline">Ctrl/⌘ + Enter to import</span>
                  </div>
                </div>
              </section>

              {/* preview pane */}
              <section
                className={`${pane === "preview" ? "flex" : "hidden"} lg:flex flex-col min-h-0 min-w-0 bg-[var(--bg-surface)]`}
                aria-label="Import preview"
                aria-live="polite"
              >
                <div className={`flex-1 min-h-0 overflow-y-auto thin-scroll transition-opacity ${stale ? "opacity-60" : ""}`}>
                  <ImportPreview status={status} result={result} onGoToLine={goToLine} />

                  {result?.ok && (
                    <div className="px-4 sm:px-5 pb-5">
                      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-3.5">
                        <div className="flex items-start gap-3">
                          <ShieldCheck size={16} className="text-[var(--accent-signal)] mt-0.5 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                              Check the result with the compiler
                            </div>
                            <p className="text-[11.5px] text-[var(--text-tertiary)] leading-relaxed mt-0.5">
                              Compiles your source and the code these nodes regenerate with solc {SOLC_VERSION}, then
                              compares every contract&apos;s interface (ABI) and storage layout.
                            </p>
                            <button
                              type="button"
                              onClick={handleVerify}
                              disabled={verifyCurrent?.state === "running" || stale}
                              className="mt-2.5 flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-primary)] px-3 py-1.5 rounded-md border border-[var(--border-strong)] hover:bg-[var(--bg-void)] disabled:opacity-50"
                            >
                              {verifyCurrent?.state === "running" ? (
                                <Loader2 size={12} className="animate-spin" />
                              ) : (
                                <ShieldCheck size={12} />
                              )}
                              {verifyCurrent?.state === "running"
                                ? "Compiling both versions…"
                                : verifyCurrent
                                  ? "Check again"
                                  : "Verify with compiler"}
                            </button>

                            {verifyCurrent?.state === "error" && (
                              <p className="mt-3 text-[11.5px] text-[var(--accent-critical)] leading-relaxed whitespace-pre-wrap break-words">
                                {verifyCurrent.message}
                              </p>
                            )}
                            {verifyCurrent?.state === "done" && <VerifyOutcome data={verifyCurrent.data} />}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            </div>

            {/* footer */}
            <div className="shrink-0 flex flex-col sm:flex-row sm:items-center gap-3 px-4 sm:px-5 py-3 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              <div className="flex-1 min-w-0">
                {hasCanvas ? (
                  <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <legend className="sr-only">Where to put the imported nodes</legend>
                    {(
                      [
                        ["append", "Add below what’s on the canvas"],
                        ["replace", `Replace the canvas (${canvasNodeCount} node${canvasNodeCount === 1 ? "" : "s"})`],
                      ] as const
                    ).map(([value, label]) => (
                      <label
                        key={value}
                        className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-secondary)] cursor-pointer"
                      >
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
                  <p className="text-[11.5px] text-[var(--text-tertiary)]">
                    Imports run entirely in your browser — nothing is uploaded unless you press “Verify with compiler”.
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 justify-end">
                <button
                  type="button"
                  onClick={handleClose}
                  className="text-[12px] font-medium px-3.5 py-2 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleImport}
                  disabled={!canImport}
                  className={`flex items-center gap-1.5 text-[12px] font-medium px-4 py-2 rounded-md text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                    confirmReplace ? "bg-[var(--accent-critical)] hover:opacity-90" : "bg-[var(--accent-avax)] hover:bg-[var(--accent-avax)]/85"
                  }`}
                >
                  {importing && <Loader2 size={12} className="animate-spin" />}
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

function VerifyOutcome({ data }: { data: VerifyResult }) {
  if (data.verdict === "error") {
    const lines = [...data.originalErrors.map((m) => ({ who: "Your source", m })), ...data.generatedErrors.map((m) => ({ who: "Regenerated code", m }))];
    return (
      <div className="mt-3 space-y-2">
        <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--accent-warn)]">
          <AlertTriangle size={13} />
          Couldn&apos;t compare — {data.originalErrors.length ? "your source doesn’t compile here" : "the regenerated code doesn’t compile"}
        </div>
        <p className="text-[11px] text-[var(--text-tertiary)] leading-relaxed">
          The check compiles with solc {SOLC_VERSION} and OpenZeppelin 5. Sources that import files other than
          OpenZeppelin, or that rely on older OpenZeppelin APIs, can&apos;t be compiled here.
        </p>
        <pre className="max-h-44 overflow-auto thin-scroll whitespace-pre-wrap break-words text-[10.5px] leading-relaxed font-mono text-[var(--text-secondary)] bg-[var(--bg-void)] border border-[var(--border-hairline)] rounded-md p-2.5">
          {lines
            .slice(0, 4)
            .map((l) => `${l.who}:\n${l.m.trim()}`)
            .join("\n\n")}
        </pre>
      </div>
    );
  }

  const identical = data.verdict === "identical";
  return (
    <div className="mt-3 space-y-2">
      <div
        className={`flex items-start gap-1.5 text-[12px] font-medium ${
          identical ? "text-[var(--accent-signal)]" : "text-[var(--accent-warn)]"
        }`}
      >
        {identical ? <CheckCircle2 size={14} className="mt-px shrink-0" /> : <XCircle size={14} className="mt-px shrink-0" />}
        <span>
          {identical
            ? `Verified — same interface and storage layout for all ${data.comparison.length} compiled contract${data.comparison.length === 1 ? "" : "s"}.`
            : "Differences found between your source and what the nodes regenerate."}
        </span>
      </div>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1">
        {data.comparison.map((c) => {
          const ok = c.abi === "identical" && c.storage === "identical";
          return (
            <li
              key={c.contract}
              className="flex items-center gap-2 text-[11px] rounded-md border border-[var(--border-hairline)] bg-[var(--bg-void)] px-2 py-1"
            >
              <span className={ok ? "text-[var(--accent-signal)]" : "text-[var(--accent-warn)]"}>{ok ? "✓" : "✗"}</span>
              <span className="font-mono text-[var(--text-secondary)] truncate">{c.contract}</span>
              {!ok && (
                <span className="ml-auto text-[10px] text-[var(--text-tertiary)] shrink-0">
                  {c.abi !== "identical" ? `ABI ${c.abi}` : ""}
                  {c.abi !== "identical" && c.storage !== "identical" ? " · " : ""}
                  {c.storage !== "identical" ? "storage differs" : ""}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {!identical && (
        <p className="text-[11px] text-[var(--text-tertiary)] leading-relaxed">
          You can still import — the nodes are editable — but review the contracts marked ✗ against your original.
        </p>
      )}
    </div>
  );
}
