"use client";

import { useCallback, useEffect, useState } from "react";
import { api, btn, card, field, primary, Status, td, th } from "./ui";

interface Code {
  _id: string;
  days: number;
  maxUses: number;
  uses: number;
  expiresAt: number | null;
  disabled: boolean;
  note: string;
  createdAt: number;
}

/** Make Pro codes (days of Pro, single or multi-use) and switch them off. */
export function CodesTab() {
  const [codes, setCodes] = useState<Code[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ days: "30", maxUses: "1", expiresInDays: "", count: "1", code: "", note: "" });
  const [fresh, setFresh] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    try {
      const r = await api<{ codes: Code[] }>("/api/admin/codes");
      setNow(Date.now());
      setCodes(r.codes);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load codes.");
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function create() {
    setBusy(true);
    setMsg(null);
    try {
      const body = { days: form.days, maxUses: form.maxUses, expiresInDays: form.expiresInDays, count: form.code.trim() ? 1 : form.count, code: form.code, note: form.note };
      const r = await api<{ codes: Code[] }>("/api/admin/codes", { method: "POST", body });
      setFresh(r.codes.map((c) => c._id));
      setMsg({ ok: true, text: `Made ${r.codes.length} code${r.codes.length === 1 ? "" : "s"}.` });
      await load();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't make the codes." });
    } finally {
      setBusy(false);
    }
  }
  async function toggle(c: Code) {
    try {
      await api("/api/admin/codes", { method: "PATCH", body: { code: c._id, disabled: !c.disabled } });
      await load();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't change the code." });
    }
  }

  const status = (c: Code) => (c.disabled ? "off" : c.expiresAt !== null && c.expiresAt <= now ? "expired" : c.uses >= c.maxUses ? "used up" : "active");
  const lbl = "text-[12px] text-[var(--text-secondary)]";
  return (
    <div className="mt-5" data-testid="codes-tab">
      <h2 className="text-[13px] font-semibold mb-1">Pro codes</h2>
      <p className="text-[11.5px] text-[var(--text-tertiary)] mb-2 leading-snug">
        A code gives Pro for a number of days. If someone already has Pro time left, the days are added on top. People with an active subscription can&apos;t use one. Share codes privately; anyone who has one can use it.
      </p>
      <form
        className={`${card} p-4 grid gap-3 sm:grid-cols-3`}
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <label className={lbl}>
          Days of Pro
          <input data-testid="code-days" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} inputMode="numeric" className={`${field} block w-full mt-1`} />
        </label>
        <label className={lbl}>
          Times it can be used (in total)
          <input data-testid="code-uses" value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value })} inputMode="numeric" className={`${field} block w-full mt-1`} />
        </label>
        <label className={lbl}>
          Stops working after (days, optional)
          <input data-testid="code-expires" value={form.expiresInDays} onChange={(e) => setForm({ ...form, expiresInDays: e.target.value })} inputMode="numeric" placeholder="never" className={`${field} block w-full mt-1`} />
        </label>
        <label className={lbl}>
          How many codes to make
          <input data-testid="code-count" value={form.count} disabled={!!form.code.trim()} onChange={(e) => setForm({ ...form, count: e.target.value })} inputMode="numeric" className={`${field} block w-full mt-1 disabled:opacity-50`} />
        </label>
        <label className={lbl}>
          Or your own code (e.g. LAUNCH30)
          <input data-testid="code-custom" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} autoCapitalize="characters" spellCheck={false} className={`${field} block w-full mt-1 font-mono`} />
        </label>
        <label className={lbl}>
          Note for yourself
          <input data-testid="code-note" maxLength={100} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={`${field} block w-full mt-1`} />
        </label>
        <div className="sm:col-span-3 flex items-center gap-3">
          <button type="submit" disabled={busy} data-testid="code-create" className={primary}>
            Make codes
          </button>
          <Status msg={msg} />
        </div>
      </form>

      {fresh.length > 0 && (
        <div className={`${card} p-3 mt-3`} data-testid="codes-fresh">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[12px] font-medium">New codes</span>
            <button className={btn} onClick={() => void navigator.clipboard?.writeText(fresh.join("\n")).catch(() => undefined)}>
              Copy all
            </button>
          </div>
          <pre className="font-mono text-[12px] text-[var(--text-primary)] whitespace-pre-wrap select-all">{fresh.join("\n")}</pre>
        </div>
      )}

      {error && <p role="alert" className="mt-3 text-[12px] text-[var(--danger-text)]">{error}</p>}
      <div className={`${card} mt-4 overflow-x-auto`}>
        <table className="w-full" data-testid="codes-table">
          <thead>
            <tr className="border-b border-[var(--border-hairline)]">
              <th className={th}>Code</th>
              <th className={th}>Days</th>
              <th className={th}>Used</th>
              <th className={th}>Stops</th>
              <th className={th}>Status</th>
              <th className={th}>Note</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {(codes ?? []).map((c) => (
              <tr key={c._id} className="border-b border-[var(--border-hairline)] last:border-0" data-testid={`code-row-${c._id}`}>
                <td className={`${td} font-mono text-[var(--text-primary)]`}>{c._id}</td>
                <td className={td}>{c.days}</td>
                <td className={td}>
                  {c.uses} / {c.maxUses}
                </td>
                <td className={td}>{c.expiresAt ? new Date(c.expiresAt).toLocaleDateString() : "never"}</td>
                <td className={td} data-testid={`code-status-${c._id}`}>{status(c)}</td>
                <td className={td}>{c.note}</td>
                <td className={td}>
                  <button onClick={() => void toggle(c)} data-testid={`code-toggle-${c._id}`} className="underline text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                    {c.disabled ? "Turn on" : "Turn off"}
                  </button>
                </td>
              </tr>
            ))}
            {codes && codes.length === 0 && (
              <tr>
                <td className={td} colSpan={7}>
                  No codes yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
