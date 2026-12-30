"use client";

import { useState } from "react";

/** A small "Have a code?" box. Calls onRedeemed after the server adds the Pro days. */
export function RedeemCode({ onRedeemed, compact = false }: { onRedeemed?: () => void; compact?: boolean }) {
  const [open, setOpen] = useState(!compact);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/redeem", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
      const j = (await res.json().catch(() => null)) as { planUntil?: number; days?: number; error?: string } | null;
      if (!res.ok || !j?.planUntil) throw new Error(j?.error ?? "Couldn't use that code.");
      setMsg({ ok: true, text: `Done. You have Pro until ${new Date(j.planUntil).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}.` });
      setCode("");
      onRedeemed?.();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't use that code." });
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} data-testid="redeem-open" className="mt-2 text-[11px] text-[var(--accent-signal)] hover:underline">
        Have a Pro code?
      </button>
    );
  return (
    <div className={compact ? "mt-2" : "mt-6"} data-testid="redeem">
      {!compact && <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">Have a Pro code?</h2>}
      <form
        className="mt-1.5 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="FLAVA-XXXX-XXXX-XXXX"
          aria-label="Pro code"
          autoCapitalize="characters"
          spellCheck={false}
          data-testid="redeem-input"
          className="flex-1 min-w-0 font-mono bg-[var(--bg-base)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
        />
        <button type="submit" disabled={busy || !code.trim()} data-testid="redeem-submit" className="text-[12px] font-medium px-3 py-1.5 rounded-lg border border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-raised)] disabled:opacity-50">
          {busy ? "Checking…" : "Use code"}
        </button>
      </form>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} data-testid="redeem-msg" className={`mt-1.5 text-[11.5px] ${msg.ok ? "text-[var(--accent-signal)]" : "text-[var(--danger-text)]"}`}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
