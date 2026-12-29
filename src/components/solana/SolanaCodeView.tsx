"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Check, Copy, Download, FileArchive } from "lucide-react";
import type { AnchorResult } from "@/lib/solana/anchor-compiler";
import { anchorProjectFiles, anchorProjectZip } from "@/lib/solana/anchor-project";
import { downloadBlob } from "@/lib/export-project";
import { LintView } from "@/components/lint/LintView";
import { lintAnchor } from "@/lib/lint/anchor-lint";

export function SolanaCodeView({ result }: { result: AnchorResult }) {
  const files = useMemo(() => (result.idl ? anchorProjectFiles(result) : []), [result]);
  const [active, setActive] = useState<string>("lib.rs");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const labelOf = (path: string) =>
    path.startsWith("programs/") && path.endsWith("Cargo.toml") ? "program Cargo.toml" : path === "Cargo.toml" ? "workspace Cargo.toml" : path.startsWith("client/") ? `client/${path.split("/").pop()}` : path.split("/").pop()!;
  const lint = useMemo(() => (result.idl ? lintAnchor(result.rust) : null), [result]);
  const lintBadge = lint ? lint.counts.high + lint.counts.medium : 0;
  const fileTabs = files.map((f) => ({ key: labelOf(f.path), file: f as (typeof files)[number] | null }));
  // lib.rs and the IDL first, then the discriminators, then the rest of the project.
  const tabs = [...fileTabs.slice(0, 2), { key: "Discriminators", file: null as (typeof files)[number] | null }, { key: "Lint", file: null as (typeof files)[number] | null }, ...fileTabs.slice(2)];
  const tab = tabs.find((t) => t.key === active) ?? tabs[0];
  const empty = !result.idl;

  async function copy() {
    if (!tab?.file) return;
    try {
      await navigator.clipboard.writeText(tab.file.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard can be blocked; the text is selectable */
    }
  }
  function download() {
    if (!tab?.file) return;
    downloadBlob(new Blob([tab.file.content], { type: "text/plain" }), tab.file.path.split("/").pop()!);
  }
  async function zip() {
    setBusy(true);
    try {
      downloadBlob(await anchorProjectZip(result), `${result.programName}-anchor.zip`);
    } finally {
      setBusy(false);
    }
  }

  const btn = "shrink-0 whitespace-nowrap flex items-center gap-1.5 text-[11.5px] font-medium px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors";

  if (empty && result.errors.length === 0) {
    return (
      <div className="h-full flex items-center justify-center p-6 text-center text-[13px] text-[var(--text-tertiary)]" data-testid="solana-empty-code">
        Add a Program node and some instructions on the canvas, or load a template, to see the Anchor code here.
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col min-h-0" data-tour="code-view">
      {(result.errors.length > 0 || result.warnings.length > 0) && (
        <div className="shrink-0 max-h-40 overflow-y-auto thin-scroll border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2.5 space-y-1" data-testid="solana-issues">
          {result.errors.map((e, i) => (
            <p key={`e${i}`} className="text-[11.5px] text-[var(--danger-soft)] flex gap-1.5"><AlertTriangle size={12} className="mt-0.5 shrink-0" />{e}</p>
          ))}
          {result.warnings.map((w, i) => (
            <p key={`w${i}`} className="text-[11.5px] text-[var(--accent-warn)] flex gap-1.5"><AlertTriangle size={12} className="mt-0.5 shrink-0" />{w}</p>
          ))}
        </div>
      )}

      {!empty && (
        <>
          <div className="shrink-0 flex items-center gap-2 px-3 sm:px-5 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            <div className="flex items-center gap-1 flex-1 min-w-0 overflow-x-auto thin-scroll">
              {tabs.map((t) => (
                <button key={t.key} onClick={() => setActive(t.key)} className={`shrink-0 text-[11.5px] font-mono px-2.5 py-1 rounded-md ${tab?.key === t.key ? "bg-[var(--bg-raised)] text-[var(--text-primary)]" : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"}`}>
                  {t.key}
                  {t.key === "Lint" && lintBadge > 0 && (
                    <span className="ml-1.5 inline-block min-w-4 text-center text-[9.5px] leading-4 rounded-full bg-[var(--accent-warn)]/20 text-[var(--accent-warn)]" data-testid="lint-badge">{lintBadge}</span>
                  )}
                </button>
              ))}
            </div>
            <button className={btn} onClick={() => void copy()} disabled={!tab?.file}>
              {copied ? <Check size={12} /> : <Copy size={12} />}
              {copied ? "Copied" : "Copy"}
            </button>
            <button className={btn} onClick={download} disabled={!tab?.file}>
              <Download size={12} /> Download
            </button>
            <button className={btn} onClick={() => void zip()} disabled={busy || result.errors.length > 0} title={result.errors.length ? "Fix the errors first" : "Anchor workspace: program, IDL, Anchor.toml, tests"}>
              <FileArchive size={12} /> Anchor project (.zip)
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-auto thin-scroll bg-[var(--bg-base)]">
            {tab?.file ? (
              <>
                <p className="px-5 pt-3 text-[10.5px] font-mono text-[var(--text-tertiary)]">{tab.file.path}</p>
                <pre className="px-5 py-3 text-[12px] leading-[1.6] font-mono text-[var(--text-primary)] whitespace-pre" data-testid="solana-code">{tab.file.content}</pre>
              </>
            ) : tab?.key === "Lint" ? (
              lint && <LintView report={lint} subject="program" />
            ) : (
              <Discriminators result={result} />
            )}
          </div>
        </>
      )}
    </div>
  );
}

const hex = (d: number[]) => d.map((b) => b.toString(16).padStart(2, "0")).join("");

function Discriminators({ result }: { result: AnchorResult }) {
  const idl = result.idl!;
  const rows = [
    ...idl.instructions.map((i) => ({ kind: "instruction", name: i.name, pre: `global:${i.name}`, d: i.discriminator })),
    ...idl.accounts.map((a) => ({ kind: "account", name: a.name, pre: `account:${a.name}`, d: a.discriminator })),
    ...idl.events.map((e) => ({ kind: "event", name: e.name, pre: `event:${e.name}`, d: e.discriminator })),
  ];
  return (
    <div className="px-5 py-4" data-testid="solana-discriminators">
      <p className="text-[12px] text-[var(--text-secondary)] mb-3 max-w-2xl">
        The first 8 bytes of every instruction, account and event are the first 8 bytes of the SHA-256 of the text shown. Clients use them to tell data apart.
      </p>
      <table className="text-[11.5px] w-full max-w-3xl">
        <thead>
          <tr className="text-left text-[var(--text-tertiary)] uppercase text-[10px] tracking-wider">
            <th className="py-1 pr-3 font-medium">Kind</th><th className="py-1 pr-3 font-medium">Name</th><th className="py-1 pr-3 font-medium">Hashed text</th><th className="py-1 font-medium">Bytes</th>
          </tr>
        </thead>
        <tbody className="font-mono">
          {rows.map((r) => (
            <tr key={r.pre} className="border-t border-[var(--border-hairline)]">
              <td className="py-1.5 pr-3 text-[var(--text-tertiary)]">{r.kind}</td>
              <td className="py-1.5 pr-3 text-[var(--text-primary)]">{r.name}</td>
              <td className="py-1.5 pr-3 text-[var(--text-secondary)]">{r.pre}</td>
              <td className="py-1.5 text-[var(--text-primary)]" title={`[${r.d.join(", ")}]`}>{hex(r.d)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {Object.keys(result.accountSizes).length > 0 && (
        <>
          <h3 className="text-[10.5px] uppercase tracking-wider text-[var(--text-tertiary)] mt-6 mb-2">Account sizes</h3>
          <table className="text-[11.5px] font-mono">
            <tbody>
              {Object.entries(result.accountSizes).map(([n, s]) => (
                <tr key={n}><td className="pr-6 py-0.5 text-[var(--text-primary)]">{n}</td><td className="text-[var(--text-secondary)]">{s} bytes</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
