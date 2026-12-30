"use client";

export const card = "rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]";
export const th = "text-left font-medium text-[11px] uppercase tracking-wide text-[var(--text-tertiary)] px-3 py-2 whitespace-nowrap";
export const td = "px-3 py-2 text-[12px] text-[var(--text-secondary)] whitespace-nowrap";
export const field = "bg-[var(--bg-base)] border border-[var(--border-hairline)] rounded px-2 py-1 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]";
export const btn = "text-[12px] font-medium px-3 py-1.5 rounded-md border border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-raised)] disabled:opacity-50";
export const primary = "text-[12px] font-medium px-3 py-1.5 rounded-md bg-[var(--accent-avax)] text-white hover:opacity-90 disabled:opacity-50";

export async function api<T>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(url, { method: init?.method ?? "GET", cache: "no-store", ...(init?.body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(init.body) } : {}) });
  const j = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(j?.error ?? (res.status === 401 ? "Sign in with an admin account first." : "Something went wrong."));
  return j as T;
}

export function Status({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  return (
    <span role={msg.ok ? "status" : "alert"} data-testid="admin-status" className={`text-[12px] ${msg.ok ? "text-[var(--accent-signal)]" : "text-[var(--danger-text)]"}`}>
      {msg.text}
    </span>
  );
}
