"use client";

import { useMemo, useState } from "react";
import { GitCompare } from "lucide-react";
import { guardedFetch } from "@/lib/api-client";
import { diffStorageLayout, type LayoutDiff } from "@/lib/evm/storage-diff";
import { Box, Busy, Note, btnCls, inputCls, label, primaryBtn } from "./parts";

const KEY = "afb.baseline.v1";
const read = (name: string) => {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string>)[name] ?? "";
  } catch {
    return "";
  }
};
const write = (name: string, code: string) => {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string>;
    m[name] = code;
    localStorage.setItem(KEY, JSON.stringify(m));
  } catch {
    /* storage unavailable: pasting works as well */
  }
};
const contractsIn = (code: string) => [...code.matchAll(/^\s*(?:abstract\s+)?contract\s+(\w+)/gm)].map((m) => m[1]);

const COLORS = { problem: "var(--accent-critical)", warning: "var(--accent-warn)", ok: "var(--accent-signal)" } as const;
const STATUS_LABEL = { same: "", renamed: "renamed", changed: "changed", removed: "removed", added: "new", gap: "gap" } as const;

export function EvmStorage({ code, contractName }: { code: string; contractName: string }) {
  const [oldCode, setOldCode] = useState(() => read(contractName));
  const [oldName, setOldName] = useState(contractName);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState("");
  const [diff, setDiff] = useState<LayoutDiff | null>(null);
  const names = useMemo(() => contractsIn(oldCode), [oldCode]);
  const nameOk = names.includes(oldName);

  async function compare() {
    setErr("");
    setDiff(null);
    if (!oldCode.trim()) return setErr("Paste the version that is already deployed, or save the current code as the deployed version first.");
    const useName = nameOk ? oldName : names.length === 1 ? names[0] : oldName;
    setBusy(true);
    try {
      const res = await guardedFetch("/api/storage-layout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ oldCode, oldName: useName, newCode: code, newName: contractName }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't compare.");
      setDiff(diffStorageLayout(data.oldLayout, data.newLayout));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't compare.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 max-w-3xl" data-testid="evm-storage">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        An upgrade keeps the proxy&apos;s existing data, so the new version must read every old variable from the same place. Compare the deployed version with the code on the canvas before you upgrade.
      </p>
      <div>
        <div className={label}>Deployed version (the old code)</div>
        <textarea className={`${inputCls} w-full h-40 resize-y`} value={oldCode} onChange={(e) => { setOldCode(e.target.value); setSaved(""); }} placeholder="Paste the Solidity you deployed, or save the canvas code below before you start changing it." spellCheck={false} data-testid="st-old" />
        <div className="flex items-center gap-2 mt-1.5 flex-wrap">
          <button className={btnCls} onClick={() => { write(contractName, code); setOldCode(code); setSaved("Saved. Edit the canvas as you like, then compare."); }} data-testid="st-save">
            Use the current code as the deployed version
          </button>
          {names.length > 1 && (
            <select className={`${inputCls} !flex-none`} value={nameOk ? oldName : names[0]} onChange={(e) => setOldName(e.target.value)} data-testid="st-old-name">
              {names.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          )}
        </div>
        {saved && <Note tone="ok" testid="st-saved">{saved}</Note>}
      </div>
      <div className="flex items-center gap-2">
        <button className={primaryBtn} onClick={() => void compare()} disabled={busy} data-testid="st-compare">
          <GitCompare size={12} /> Compare with {contractName} on the canvas
        </button>
        {busy && <Busy>Comparing…</Busy>}
      </div>
      {err && <Note tone="error" testid="st-error">{err}</Note>}
      {diff && (
        <div className="space-y-3" data-testid="st-result">
          <Box>
            <div className="text-[12.5px] font-medium" style={{ color: diff.safe ? COLORS.ok : COLORS.problem }} data-testid="st-verdict" data-safe={diff.safe}>
              {diff.safe ? "Safe to upgrade: existing data stays where it is." : `Not safe to upgrade: ${diff.findings.filter((f) => f.level === "problem").length} problem${diff.findings.filter((f) => f.level === "problem").length === 1 ? "" : "s"} would corrupt existing data.`}
            </div>
          </Box>
          <ul className="space-y-1.5" data-testid="st-findings">
            {diff.findings.map((f, i) => (
              <li key={i} className="text-[11.5px] leading-snug" style={{ color: COLORS[f.level] }} data-level={f.level}>
                {f.level === "problem" ? "Problem: " : f.level === "warning" ? "Check: " : ""}
                {f.text}
              </li>
            ))}
          </ul>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] font-mono" data-testid="st-rows">
              <thead>
                <tr className="text-left text-[var(--text-tertiary)]">
                  <th className="py-1 pr-3">Slot</th>
                  <th className="pr-3">Byte</th>
                  <th className="pr-3">Variable</th>
                  <th className="pr-3">Type</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {diff.rows.map((r, i) => (
                  <tr key={i} className="border-t border-[var(--border-hairline)]" data-status={r.status}>
                    <td className="py-1 pr-3">{r.slot}</td>
                    <td className="pr-3">{r.offset}</td>
                    <td className="pr-3 text-[var(--text-primary)]">{r.name}</td>
                    <td className="pr-3">{r.type}</td>
                    <td style={{ color: r.status === "changed" || r.status === "removed" ? COLORS.problem : r.status === "renamed" ? COLORS.warning : r.status === "added" ? COLORS.ok : undefined }}>{STATUS_LABEL[r.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Note>This compares storage layouts only. It does not check that your initializer is correct, that the new version keeps working with the old data, or access control on the upgrade function.</Note>
        </div>
      )}
    </div>
  );
}
