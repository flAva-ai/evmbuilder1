"use client";

import { useEffect, useMemo, useState } from "react";
import { Copy, Check, ShieldCheck, Loader2, AlertTriangle, Download } from "lucide-react";
import { useFlowStore } from "@/lib/flow-store";
import { useDemoStore } from "@/lib/demo-store";
import { useWalletStore } from "@/lib/wallet-store";
import { getMockAuditResult } from "@/lib/mock-audit";
import { compileToSolidity } from "@/lib/compiler";
import { highlightSolidity } from "@/lib/highlight-solidity";
import { exportProjectZip, downloadBlob } from "@/lib/export-project";
import { DeployPanel } from "./DeployPanel";
import { InteractPanel } from "./InteractPanel";
import { TxDecoderPanel } from "./TxDecoderPanel";
import { EvmTools } from "@/components/tools/EvmTools";
import { useArtifacts, isCurrent } from "@/lib/evm/artifacts-store";
import { LintView } from "@/components/lint/LintView";
import { lintSolidity } from "@/lib/lint/solidity-lint";
import type { AuditResponse, CompiledContractInfo, DeployPreviewResponse } from "@/types/flow";
import { guardedFetch } from "@/lib/api-client";

const SEVERITY_COLOR: Record<string, string> = {
  critical: "var(--accent-critical)",
  high: "#ff8a5c",
  medium: "var(--accent-warn)",
  low: "var(--accent-signal)",
  info: "var(--text-tertiary)",
};

type Tab = "code" | "lint" | "audit" | "deploy" | "interact" | "tx" | "tools";
const TAB_LABEL: Record<Tab, string> = { code: "Compiled code", lint: "Lint", audit: "Audit", deploy: "Deploy", interact: "Interact", tx: "Transaction", tools: "Tools" };

/** Which contract in the file gets deployed. Only shown when there's a real choice. */
function TargetPicker({
  contracts,
  value,
  onChange,
}: {
  contracts: CompiledContractInfo[];
  value: string;
  onChange: (name: string) => void;
}) {
  const deployable = contracts.filter((c) => c.deployable);
  if (deployable.length < 2) return null;
  return (
    <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
      <span className="shrink-0">Deploy</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Contract to deploy"
        className="max-w-[10rem] truncate bg-[var(--bg-raised)] text-[var(--text-primary)] text-[11.5px] rounded-md border border-[var(--border-hairline)] hover:border-[var(--border-strong)] focus:border-[var(--border-strong)] outline-none px-2 py-1.5"
      >
        {deployable.map((c) => (
          <option key={c.name} value={c.name}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function CodeView() {
  const nodes = useFlowStore((s) => s.nodes);
  const edges = useFlowStore((s) => s.edges);
  const deployTarget = useFlowStore((s) => s.deployTarget);
  const setDeployTarget = useFlowStore((s) => s.setDeployTarget);
  const network = useWalletStore((s) => s.network);
  const customNetworks = useWalletStore((s) => s.customNetworks);
  const demoEnabled = useDemoStore((s) => s.enabled);
  const [tab, setTab] = useState<Tab>("code");
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditResult, setAuditResult] = useState<AuditResponse | null>(null);

  const [showScript, setShowScript] = useState(false);
  // The generated script is stored with the contract it was made for, so it can
  // never be shown for a different target than the one currently selected.
  const [script, setScript] = useState<{ key: string; data: DeployPreviewResponse | null } | null>(null);

  const compiled = useMemo(
    () => compileToSolidity(nodes, edges, { target: deployTarget }),
    [nodes, edges, deployTarget]
  );
  const highlighted = useMemo(() => highlightSolidity(compiled.code), [compiled.code]);
  const lint = useMemo(() => (compiled.errors.length ? null : lintSolidity(compiled.code)), [compiled.code, compiled.errors.length]);
  const lintBadge = lint ? lint.counts.high + lint.counts.medium : 0;

  const scriptKey = compiled.canDeploy ? compiled.contractName : "";
  const scriptNet = `${scriptKey}@${network}`;
  const scriptCurrent = script && script.key === scriptNet ? script : null;
  const deployScriptResult = scriptCurrent?.data ?? null;
  const deployScriptLoading = showScript && !!scriptKey && !scriptCurrent;

  useEffect(() => {
    if (!showScript || !scriptKey) return;
    let cancelled = false;
    guardedFetch("/api/deploy-preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: compiled.code,
        contractName: scriptKey,
        network,
        customNetwork: (() => {
          const c = customNetworks.find((n) => n.key === network);
          return c
            ? {
                name: c.label,
                chainId: c.chain.id,
                rpcUrl: c.chain.rpcUrls.default.http[0],
                symbol: c.chain.nativeCurrency.symbol,
                explorerUrl: c.chain.blockExplorers?.default.url,
              }
            : undefined;
        })(),
      }),
    })
      .then((res) => (res.ok ? (res.json() as Promise<DeployPreviewResponse>) : null))
      .catch(() => null)
      .then((data) => {
        if (!cancelled) setScript({ key: scriptNet, data });
      });
    return () => {
      cancelled = true;
    };
    // The script depends on the contract name only; compiled.code is just the payload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showScript, scriptKey, network, customNetworks]);

  async function handleCopy() {
    await navigator.clipboard.writeText(compiled.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function handleExportZip() {
    setExporting(true);
    try {
      // If the tools already compiled this exact contract, the download includes the generated tests.
      const art = useArtifacts.getState();
      const abi = isCurrent(art, compiled.code, compiled.contractName) ? (art.data?.abi as never) : undefined;
      const blob = await exportProjectZip({
        code: compiled.code,
        contractName: compiled.contractName,
        abi,
      });
      downloadBlob(blob, `${compiled.contractName || "avalanche-contract"}.zip`);
    } finally {
      setExporting(false);
    }
  }

  async function handleAudit() {
    setTab("audit");
    setAuditLoading(true);
    setAuditError(null);
    try {
      if (demoEnabled) {
        const { result, delayMs } = getMockAuditResult();
        await new Promise((r) => setTimeout(r, delayMs));
        setAuditResult(result);
        return;
      }
      const res = await guardedFetch("/api/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: compiled.code }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? `Request failed (${res.status})`);
      }
      setAuditResult(await res.json());
    } catch (e) {
      setAuditError(e instanceof Error ? e.message : "Audit failed");
    } finally {
      setAuditLoading(false);
    }
  }

  const hasErrors = compiled.errors.length > 0;
  const nothingToDeploy = !hasErrors && !compiled.canDeploy;
  const pickerShown = compiled.contracts.filter((c) => c.deployable).length > 1;

  return (
    <div className="h-full flex flex-col min-h-0" data-tour="code-view">
      {/* header */}
      <div className="min-h-11 shrink-0 flex items-center justify-between gap-2 px-3 sm:px-4 border-b border-[var(--border-hairline)] flex-wrap py-1.5">
        <div className="flex items-center gap-1 overflow-x-auto thin-scroll">
          {(["code", "lint", "audit", "deploy", "interact", "tx", "tools"] as Tab[]).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              data-testid={`code-tab-${t}`}
              data-tour={`codetab-${t}`}
              className={`relative shrink-0 text-[11.5px] font-medium px-3 py-1.5 rounded-md capitalize transition-colors ${
                tab === t
                  ? "bg-[var(--bg-raised)] text-[var(--text-primary)]"
                  : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
              }`}
            >
              <span className="hidden sm:inline">{TAB_LABEL[t]}</span>
              <span className="sm:hidden">{t === "code" ? "Code" : t === "tx" ? "Tx" : TAB_LABEL[t]}</span>
              {t === "lint" && lintBadge > 0 && (
                <span className="ml-1.5 inline-block min-w-4 text-center text-[9.5px] leading-4 rounded-full bg-[var(--accent-warn)]/20 text-[var(--accent-warn)]" data-testid="lint-badge">{lintBadge}</span>
              )}
            </button>
          ))}
          {hasErrors && (
            <span className="hidden md:flex items-center gap-1 text-[10.5px] text-[var(--accent-warn)] ml-1 shrink-0">
              <AlertTriangle size={11} />
              {compiled.errors[0]}
            </span>
          )}
          {!hasErrors && compiled.warnings.length > 0 && (
            <span className="hidden lg:flex items-center gap-1 text-[10.5px] text-[var(--text-tertiary)] ml-1 shrink-0">
              <AlertTriangle size={11} />
              {compiled.warnings[0]}
            </span>
          )}
          {demoEnabled && (
            <span className="text-[8.5px] font-medium uppercase tracking-wide text-purple-300 bg-purple-400/10 border border-purple-400/30 rounded px-1 py-0.5 shrink-0 ml-1">
              demo
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
          {(tab === "code" || tab === "deploy") && (
            <TargetPicker
              contracts={compiled.contracts}
              value={compiled.contractName}
              onChange={setDeployTarget}
            />
          )}
          {tab === "code" && (
            <>
              <button
                onClick={handleExportZip}
                disabled={exporting || hasErrors || !compiled.canDeploy}
                title={
                  nothingToDeploy
                    ? "Nothing deployable in this file — every contract is abstract, an interface or a library"
                    : pickerShown
                      ? `Hardhat project that deploys ${compiled.contractName}`
                      : undefined
                }
                className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] hover:border-[var(--border-strong)] disabled:opacity-40"
              >
                {exporting ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Download size={12} />
                )}
                <span className="hidden sm:inline">{exporting ? "Zipping…" : "Save to ZIP"}</span>
              </button>
              <button
                onClick={handleCopy}
                className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] hover:border-[var(--border-strong)]"
              >
                {copied ? <Check size={12} /> : <Copy size={12} />}
                {copied ? "Copied" : "Copy"}
              </button>
            </>
          )}
          {tab === "audit" && (
            <button
              onClick={handleAudit}
              disabled={auditLoading || hasErrors}
              className="flex items-center gap-1 text-[11px] font-medium text-[var(--accent-warn)] hover:opacity-80 disabled:opacity-40 px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)]"
            >
              {auditLoading ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <ShieldCheck size={12} />
              )}
              Run audit
            </button>
          )}
        </div>
      </div>

      {/* content */}
      <div className="flex-1 overflow-auto thin-scroll min-h-0">
        {tab === "code" && (
          <pre className="text-[12.5px] leading-relaxed font-mono p-4 sm:p-6 whitespace-pre-wrap">
            <code
              className="text-[var(--text-secondary)]"
              dangerouslySetInnerHTML={{ __html: highlighted }}
            />
          </pre>
        )}

        {tab === "lint" &&
          (lint ? (
            <LintView report={lint} subject="contract" />
          ) : (
            <p className="p-4 sm:p-6 text-[12px] text-[var(--accent-warn)]">Fix the canvas errors first — {compiled.errors[0]}</p>
          ))}

        {tab === "audit" && (
          <div className="p-4 sm:p-6">
            {auditError && (
              <p className="text-[12px] text-[var(--accent-critical)]">{auditError}</p>
            )}
            {!auditResult && !auditError && !auditLoading && (
              <p className="text-[12px] text-[var(--text-tertiary)]">
                Run an audit to get a security and gas review of the compiled code.
              </p>
            )}
            {auditResult && (
              <div className="space-y-4 max-w-2xl">
                <div className="flex items-center gap-3">
                  <div className="text-[26px] font-semibold text-[var(--text-primary)]">
                    {auditResult.score}
                    <span className="text-[13px] text-[var(--text-tertiary)]">/100</span>
                  </div>
                  <p className="text-[12.5px] text-[var(--text-secondary)] leading-snug">
                    {auditResult.summary}
                  </p>
                </div>
                <div className="space-y-2">
                  {auditResult.findings.map((f) => (
                    <div key={f.id} className="flex items-start gap-2 text-[12.5px]">
                      <span
                        className="mt-1 w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ background: SEVERITY_COLOR[f.severity] }}
                      />
                      <div>
                        <span className="text-[var(--text-primary)] font-medium">{f.title}</span>
                        <span className="text-[var(--text-tertiary)]"> — {f.description}</span>
                        <div className="text-[var(--text-secondary)] mt-0.5">
                          {f.recommendation}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                {auditResult.gasFindings.length > 0 && (
                  <div>
                    <div className="text-[10.5px] uppercase tracking-wide text-[var(--text-tertiary)] mb-1.5">
                      Gas
                    </div>
                    <div className="space-y-1">
                      {auditResult.gasFindings.map((g) => (
                        <div key={g.id} className="text-[12.5px] text-[var(--text-secondary)]">
                          {g.title}
                          {g.estimatedSavings ? ` — ~${g.estimatedSavings}` : ""}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {tab === "tools" && (
          <div className="p-4 sm:p-6">
            <EvmTools
              key={compiled.contractName}
              code={compiled.code}
              contractName={compiled.contractName}
              blocked={hasErrors ? `Fix the canvas errors first: ${compiled.errors[0]}` : !compiled.canDeploy ? "Add a concrete contract to use the tools." : undefined}
            />
          </div>
        )}

        {tab === "tx" && (
          <div className="p-4 sm:p-6">
            <TxDecoderPanel />
          </div>
        )}

        {tab === "interact" && (
          <div className="p-4 sm:p-6">
            <InteractPanel />
          </div>
        )}

        {tab === "deploy" && (
          <div className="p-4 sm:p-6">
            {pickerShown && !hasErrors && (
              <p className="text-[11.5px] text-[var(--text-tertiary)] mb-3 max-w-xl leading-relaxed">
                This file has {compiled.contracts.length} contracts. Deploying{" "}
                <span className="text-[var(--text-primary)] font-medium">{compiled.contractName}</span>
                {" "}— the others are compiled with it as parents or helpers. Use the picker above to deploy a
                different one.
              </p>
            )}
            {nothingToDeploy ? (
              <div className="max-w-xl rounded-lg border border-[var(--accent-warn)]/40 bg-[var(--accent-warn)]/10 px-3.5 py-3 flex gap-2.5">
                <AlertTriangle size={15} className="text-[var(--accent-warn)] shrink-0 mt-0.5" />
                <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
                  Nothing in this file can be deployed on its own — every contract is abstract, an interface or a
                  library. Add a concrete contract that inherits from them (or change a contract&apos;s kind to
                  &ldquo;contract&rdquo;).
                </p>
              </div>
            ) : (
              <DeployPanel
                key={compiled.contractName}
                code={compiled.code}
                contractName={compiled.contractName}
                disabled={hasErrors}
                onReviewSecurity={() => setTab("lint")}
              />
            )}
            {hasErrors && (
              <p className="text-[12px] text-[var(--accent-warn)] mt-3">
                Fix the canvas errors first — {compiled.errors[0]}
              </p>
            )}
            <div className="mt-6 pt-4 border-t border-[var(--border-hairline)] max-w-xl">
              <button
                onClick={() => setShowScript((v) => !v)}
                className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] underline underline-offset-2"
              >
                {showScript ? "Hide" : "Show"} Hardhat deploy script instead
              </button>
              {showScript && (
                <div className="mt-3 space-y-2">
                  {deployScriptLoading && (
                    <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-tertiary)]">
                      <Loader2 size={12} className="animate-spin" />
                      Generating…
                    </div>
                  )}
                  {deployScriptResult && (
                    <>
                      <pre className="text-[11.5px] leading-relaxed font-mono text-[var(--text-secondary)] whitespace-pre-wrap bg-[var(--bg-raised)] rounded-lg p-3 border border-[var(--border-hairline)]">
                        {deployScriptResult.deployScript}
                      </pre>
                      <ul className="text-[10.5px] text-[var(--text-tertiary)] list-disc pl-4 space-y-0.5">
                        {deployScriptResult.notes.map((n, i) => (
                          <li key={i}>{n}</li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
