"use client";

import { ThemeToggle } from "@/components/ThemeToggle";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { SettingsTab } from "@/components/admin/SettingsTab";
import { CodesTab } from "@/components/admin/CodesTab";
import { TeamsTab } from "@/components/admin/TeamsTab";
import { FeedbackTab } from "@/components/admin/FeedbackTab";
<<<<<<< HEAD
<<<<<<< HEAD
import { AdsTab } from "@/components/admin/AdsTab";
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480

interface AdminUser {
  owner: string;
  family: string;
  email?: string | null;
  admin?: boolean;
  envAdmin?: boolean;
  suspended?: boolean;
  plan: "free" | "pro";
  planUntil: number | null;
  createdAt: number;
  lastLoginAt: number;
  loginCount: number;
  calls: number;
  errors: number;
  byFeature: Record<string, number>;
  lastAt: number;
  usd: number;
}
interface Data {
  days: number;
  features: Record<string, { label: string; free: number | null; pro: number | null }>;
  totals: Record<string, number>;
  totalUsd: number;
  users: AdminUser[];
  recent: { _id: string; owner: string; feature: string; at: number; status: number; ms: number }[];
}

interface Analytics {
  truncated: boolean;
  totals: { views: number; visitors: number; returning: number; signedIn: number; deploys: number; deployOk: number; deployFailed: number; deployers: number };
  daily: { day: string; views: number; visitors: number; deploys: number; deployFailed: number }[];
  topPaths: { path: string; views: number }[];
  referrers: { host: string; views: number }[];
  viewsByFamily: { evm: number; solana: number; unknown: number };
  deploysByNetwork: { family: string; network: string; ok: number; failed: number }[];
  recentDeploys: { at: number; family: string; network: string; ok: boolean; ref: string | null; label: string | null; owner: string | null }[];
}

function Bars({ rows, label, testid }: { rows: { day: string; a: number; b?: number }[]; label: string; testid: string }) {
  const max = Math.max(1, ...rows.map((r) => r.a));
  return (
    <div role="img" aria-label={label} data-testid={testid} className="flex items-end gap-px h-28 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2">
      {rows.map((r) => (
        <div key={r.day} className="flex-1 min-w-px h-full flex flex-col justify-end" title={`${r.day}: ${r.a}${r.b !== undefined ? ` (${r.b} unique)` : ""}`}>
          <div className="w-full rounded-sm bg-[var(--accent-signal)]/70" style={{ height: `${(r.a / max) * 100}%`, minHeight: r.a ? 2 : 0 }} />
        </div>
      ))}
    </div>
  );
}

const short = (o: string) => {
  if (o.startsWith("mail:")) return o.slice(5);
  const a = o.startsWith("sol:") ? o.slice(4) : o;
  return `${o.startsWith("sol:") ? "sol:" : ""}${a.slice(0, 6)}…${a.slice(-4)}`;
};

export default function AdminPage() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [an, setAn] = useState<Analytics | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
<<<<<<< HEAD
<<<<<<< HEAD
  const [tab, setTab] = useState<"overview" | "settings" | "codes" | "teams" | "feedback" | "ads">("overview");
=======
  const [tab, setTab] = useState<"overview" | "settings" | "codes" | "teams" | "feedback">("overview");
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
  const [tab, setTab] = useState<"overview" | "settings" | "codes" | "teams" | "feedback">("overview");
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/admin/usage?days=${days}`, { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(res.status === 401 ? "Sign in on the main page with an admin wallet first." : j.error ?? "Couldn't load usage.");
      setData(j as Data);
    } catch (e) {
      setData(null);
      setError(e instanceof Error ? e.message : "Couldn't load usage.");
    }
  }, [days]);

  useEffect(() => {
    let off = false;
    fetch(`/api/admin/analytics?days=${days}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Analytics>) : null))
      .then((j) => !off && setAn(j))
      .catch(() => !off && setAn(null));
    return () => {
      off = true;
    };
  }, [days]);

  useEffect(() => {
    // Fetch on mount and whenever the range changes; state is set after the awaited request, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function setPlan(owner: string, plan: "free" | "pro", d?: number) {
    setBusy(owner);
    try {
      const res = await fetch("/api/admin/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ owner, plan, days: d }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't change the plan.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't change the plan.");
    } finally {
      setBusy(null);
    }
  }

  async function flag(owner: string, body: { admin?: boolean; suspended?: boolean }) {
    setBusy(owner);
    try {
      const res = await fetch("/api/admin/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ owner, ...body }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't change the account.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't change the account.");
    } finally {
      setBusy(null);
    }
  }

  const feats = data ? Object.keys(data.features) : [];
  const th = "text-left font-medium text-[11px] uppercase tracking-wide text-[var(--text-tertiary)] px-3 py-2 whitespace-nowrap";
  const td = "px-3 py-2 text-[12px] text-[var(--text-secondary)] whitespace-nowrap";

  return (
    <main className="min-h-dvh bg-[var(--bg-void)] text-[var(--text-primary)] p-4 sm:p-6">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[18px] font-semibold">Admin</h1>
          <Link href="/" className="text-[12px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline">
            Back to the app
          </Link>
          <div className="ml-auto flex flex-wrap items-center gap-2 text-[12px]">
            <ThemeToggle />
            <label className="text-[var(--text-secondary)]">
              Range{" "}
              <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="bg-[var(--bg-base)] border border-[var(--border-hairline)] rounded px-2 py-1">
                {[1, 7, 30, 90, 365].map((d) => (
                  <option key={d} value={d}>
                    {d === 1 ? "Last day" : `Last ${d} days`}
                  </option>
                ))}
              </select>
            </label>
            <a className="px-2.5 py-1 rounded border border-[var(--border-hairline)] hover:border-[var(--border-strong)]" href={`/api/admin/usage?days=${days}&format=csv`}>
              Summary CSV
            </a>
            <a className="px-2.5 py-1 rounded border border-[var(--border-hairline)] hover:border-[var(--border-strong)]" href={`/api/admin/usage?days=${days}&format=csv&events=1`}>
              Call log CSV
            </a>
            <a className="px-2.5 py-1 rounded border border-[var(--border-hairline)] hover:border-[var(--border-strong)]" href={`/api/admin/analytics?days=${days}&format=csv`}>
              Traffic CSV
            </a>
          </div>
        </div>

        <nav aria-label="Admin sections" className="mt-4 flex flex-wrap gap-1 border-b border-[var(--border-hairline)]" data-testid="admin-tabs">
<<<<<<< HEAD
<<<<<<< HEAD
          {([["overview", "Overview"], ["settings", "Settings"], ["codes", "Pro codes"], ["teams", "Teams"], ["feedback", "Feedback"], ["ads", "Ads"]] as const).map(([id, label]) => (
=======
          {([["overview", "Overview"], ["settings", "Settings"], ["codes", "Pro codes"], ["teams", "Teams"], ["feedback", "Feedback"]] as const).map(([id, label]) => (
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
          {([["overview", "Overview"], ["settings", "Settings"], ["codes", "Pro codes"], ["teams", "Teams"], ["feedback", "Feedback"]] as const).map(([id, label]) => (
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
            <button key={id} role="tab" aria-selected={tab === id} data-testid={`admin-tab-${id}`} onClick={() => {
              setTab(id);
              if (id === "overview") void load(); // pick up accounts that signed in meanwhile
            }} className={`px-3 py-2 text-[12.5px] font-medium -mb-px border-b-2 ${tab === id ? "border-[var(--accent-avax)] text-[var(--text-primary)]" : "border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"}`}>
              {label}
            </button>
          ))}
        </nav>

        {tab === "settings" && <SettingsTab />}
        {tab === "codes" && <CodesTab />}
        {tab === "teams" && <TeamsTab who={short} />}
        {tab === "feedback" && <FeedbackTab who={short} />}
<<<<<<< HEAD
<<<<<<< HEAD
        {tab === "ads" && <AdsTab />}
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480

        {tab === "overview" && error && (
          <p role="alert" className="mt-4 text-[13px] text-[var(--danger-text)]">
            {error}
          </p>
        )}

        {tab === "overview" && data && (
          <>
            <section aria-label="Totals" className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                <div className="text-[11px] text-[var(--text-tertiary)]">Accounts</div>
                <div className="text-[18px] font-semibold" data-testid="admin-accounts">{data.users.length}</div>
              </div>
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                <div className="text-[11px] text-[var(--text-tertiary)]">Estimated AI cost</div>
                <div className="text-[18px] font-semibold" data-testid="admin-usd">${data.totalUsd.toFixed(2)}</div>
              </div>
              {feats.map((f) => (
                <div key={f} className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                  <div className="text-[11px] text-[var(--text-tertiary)]">{data.features[f].label}</div>
                  <div className="text-[18px] font-semibold">{data.totals[f] ?? 0}</div>
                </div>
              ))}
            </section>

            {an && (
              <section aria-label="Traffic and deployments" className="mt-6" data-testid="admin-analytics">
                <h2 className="text-[13px] font-semibold mb-2">Traffic and deployments</h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    ["Page views", an.totals.views, "an-views"],
                    ["Unique visitors", an.totals.visitors, "an-visitors"],
                    ["Deployments", an.totals.deployOk, "an-deploys"],
                    ["Failed deployments", an.totals.deployFailed, "an-failed"],
                    ["Returning visitors", an.totals.returning, "an-returning"],
                    ["Signed-in accounts seen", an.totals.signedIn, "an-signedin"],
                    ["People who deployed", an.totals.deployers, "an-deployers"],
                    ["Views: EVM / Solana / not chosen yet", `${an.viewsByFamily.evm} / ${an.viewsByFamily.solana} / ${an.viewsByFamily.unknown}`, "an-family"],
                  ].map(([l, v, id]) => (
                    <div key={id as string} className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                      <div className="text-[11px] text-[var(--text-tertiary)]">{l}</div>
                      <div className="text-[18px] font-semibold" data-testid={id as string}>{v}</div>
                    </div>
                  ))}
                </div>
                {an.truncated && <p className="mt-2 text-[11px] text-[var(--text-tertiary)]">Very busy range: only the newest events were counted, so these numbers are a minimum.</p>}
                <div className="mt-3 grid sm:grid-cols-2 gap-3">
                  <div>
                    <div className="text-[11px] text-[var(--text-tertiary)] mb-1">Page views per day (UTC)</div>
                    <Bars testid="chart-views" label="Page views per day" rows={an.daily.map((d) => ({ day: d.day, a: d.views, b: d.visitors }))} />
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-tertiary)] mb-1">Deployments per day (UTC)</div>
                    <Bars testid="chart-deploys" label="Deployments per day" rows={an.daily.map((d) => ({ day: d.day, a: d.deploys }))} />
                  </div>
                </div>
                <div className="mt-3 grid sm:grid-cols-3 gap-3">
                  {[
                    { t: "Top pages", rows: an.topPaths.map((p) => [p.path, p.views]), id: "an-paths" },
                    { t: "Where visitors came from", rows: an.referrers.map((r) => [r.host, r.views]), id: "an-refs", empty: "Direct visits only." },
                    { t: "Deployments by network", rows: an.deploysByNetwork.map((n) => [`${n.family} · ${n.network}`, n.failed ? `${n.ok} ok, ${n.failed} failed` : `${n.ok}`]), id: "an-networks", empty: "No deployments yet." },
                  ].map((b) => (
                    <div key={b.id} className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3" data-testid={b.id}>
                      <div className="text-[11px] text-[var(--text-tertiary)] mb-1">{b.t}</div>
                      {b.rows.length === 0 && <div className="text-[12px] text-[var(--text-secondary)]">{b.empty ?? "Nothing yet."}</div>}
                      {b.rows.map(([k, v]) => (
                        <div key={String(k)} className="flex justify-between gap-3 text-[12px] py-0.5">
                          <span className="font-mono text-[var(--text-primary)] truncate">{k}</span>
                          <span className="text-[var(--text-secondary)] whitespace-nowrap">{v}</span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
                <div className="mt-3 overflow-x-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                  <table className="w-full" data-testid="an-recent-deploys">
                    <tbody>
                      {an.recentDeploys.map((d, i) => (
                        <tr key={i} className="border-b border-[var(--border-hairline)] last:border-0">
                          <td className={td}>{new Date(d.at).toLocaleString()}</td>
                          <td className={td}>{d.family} · {d.network}</td>
                          <td className={td}>{d.label ?? "—"}</td>
                          <td className={`${td} ${d.ok ? "" : "text-[var(--danger-text)]"}`}>{d.ok ? "confirmed" : "failed"}</td>
                          <td className={`${td} font-mono`}>{d.ref ? short(d.ref) : ""}</td>
                          <td className={`${td} font-mono`}>{d.owner ? short(d.owner) : "not signed in"}</td>
                        </tr>
                      ))}
                      {an.recentDeploys.length === 0 && (
                        <tr>
                          <td className={td}>No deployments in this range.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-[11px] text-[var(--text-tertiary)]">Reported by visitors&apos; browsers, so treat it as analytics rather than proof. It stores no IP addresses, and visitors who send Do Not Track are not counted.</p>
              </section>
            )}

            <section aria-label="Accounts" className="mt-6">
              <div className="flex flex-wrap items-center gap-3 mb-2">
                <h2 className="text-[13px] font-semibold">Accounts</h2>
                <input aria-label="Search accounts" data-testid="admin-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by email or address" className="bg-[var(--bg-base)] border border-[var(--border-hairline)] rounded px-2 py-1 text-[12px] w-64 outline-none focus:border-[var(--border-strong)]" />
              </div>
              <div className="overflow-x-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                <table className="w-full" data-testid="admin-users">
                  <thead>
                    <tr className="border-b border-[var(--border-hairline)]">
                      <th className={th}>Account</th>
                      <th className={th}>Plan</th>
                      <th className={th}>Calls</th>
                      <th className={th}>Errors</th>
                      <th className={th}>AI cost</th>
                      {feats.map((f) => (
                        <th key={f} className={th}>
                          {f}
                        </th>
                      ))}
                      <th className={th}>Last sign-in</th>
                      <th className={th}>Signed in</th>
                      <th className={th} />
                    </tr>
                  </thead>
                  <tbody>
                    {data.users.filter((u) => !query.trim() || u.owner.toLowerCase().includes(query.trim().toLowerCase())).map((u) => (
                      <tr key={u.owner} className="border-b border-[var(--border-hairline)] last:border-0" data-testid={`user-row-${u.owner}`}>
                        <td className={`${td} font-mono text-[var(--text-primary)]`} title={u.owner}>
                          {short(u.owner)}
                          {u.admin && <span className="ml-1.5 rounded px-1 text-[10px] border border-[var(--border-hairline)] font-sans">admin</span>}
                          {u.suspended && <span className="ml-1.5 rounded px-1 text-[10px] border border-[var(--danger-text)] text-[var(--danger-text)] font-sans">suspended</span>}
                        </td>
                        <td className={td}>
                          {u.plan}
                          {u.plan === "pro" && u.planUntil ? ` until ${new Date(u.planUntil).toLocaleDateString()}` : ""}
                        </td>
                        <td className={td}>{u.calls}</td>
                        <td className={td}>{u.errors}</td>
                        <td className={td}>${u.usd.toFixed(3)}</td>
                        {feats.map((f) => (
                          <td key={f} className={td}>
                            {u.byFeature[f] ?? 0}
                          </td>
                        ))}
                        <td className={td}>{new Date(u.lastLoginAt).toLocaleString()}</td>
                        <td className={td}>{u.loginCount}×</td>
                        <td className={td}>
                          {u.plan === "free" ? (
                            <button disabled={busy === u.owner} onClick={() => void setPlan(u.owner, "pro", 30)} className="underline text-[var(--accent-signal)] disabled:opacity-50">
                              Give Pro (30 days)
                            </button>
                          ) : (
                            <button disabled={busy === u.owner} onClick={() => void setPlan(u.owner, "free")} className="underline text-[var(--text-tertiary)] disabled:opacity-50">
                              Back to free
                            </button>
                          )}
                          {!u.envAdmin && (
                            <button disabled={busy === u.owner} data-testid={`admin-toggle-${u.owner}`} onClick={() => void flag(u.owner, { admin: !u.admin })} className="ml-3 underline text-[var(--text-secondary)] disabled:opacity-50">
                              {u.admin ? "Remove admin" : "Make admin"}
                            </button>
                          )}
                          {!u.envAdmin && (
                            <button disabled={busy === u.owner} data-testid={`suspend-toggle-${u.owner}`} onClick={() => void flag(u.owner, { suspended: !u.suspended })} className="ml-3 underline text-[var(--text-secondary)] hover:text-[var(--danger-text)] disabled:opacity-50">
                              {u.suspended ? "Unsuspend" : "Suspend"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {data.users.length === 0 && (
                      <tr>
                        <td className={td} colSpan={9 + feats.length}>
                          Nobody has signed in yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section aria-label="Recent calls" className="mt-6">
              <h2 className="text-[13px] font-semibold mb-2">Latest calls</h2>
              <div className="overflow-x-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                <table className="w-full" data-testid="admin-recent">
                  <tbody>
                    {data.recent.map((e) => (
                      <tr key={e._id} className="border-b border-[var(--border-hairline)] last:border-0">
                        <td className={td}>{new Date(e.at).toLocaleString()}</td>
                        <td className={`${td} font-mono`}>{short(e.owner)}</td>
                        <td className={td}>{e.feature}</td>
                        <td className={`${td} ${e.status >= 400 ? "text-[var(--danger-text)]" : ""}`}>{e.status}</td>
                        <td className={td}>{e.ms} ms</td>
                      </tr>
                    ))}
                    {data.recent.length === 0 && (
                      <tr>
                        <td className={td}>No calls in this range.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
