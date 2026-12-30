"use client";

import { useCallback, useEffect, useState } from "react";
import { api, card, field, primary, Status, td, th } from "./ui";

interface View {
  features: Record<string, string>;
  defaults: { limits: Record<"free" | "pro", Record<string, number | null>>; monitors: Record<"free" | "pro", number>; deployments: Record<"free" | "pro", number> };
  limits: Record<"free" | "pro", Record<string, number | null>>;
  monitors: Record<"free" | "pro", number>;
  deployments: Record<"free" | "pro", number>;
  site: { signupsOpen: boolean; maintenance: boolean; banner: string; bannerLevel: "info" | "warning" };
  chains: { key: string; label: string; mainnet: boolean; enabled: boolean; rpcUrl: string; explorer: string; defaultRpcUrl: string; defaultExplorer: string; override: unknown }[];
  updatedAt: number | null;
  updatedBy: string | null;
}
type Msg = { ok: boolean; text: string } | null;

/** The admin's settings: site switches, plan limits, and chains. Each block saves on its own. */
export function SettingsTab() {
  const [v, setV] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [site, setSite] = useState<View["site"] | null>(null);
  const [lim, setLim] = useState<Record<"free" | "pro", Record<string, string>> | null>(null);
  const [mon, setMon] = useState<Record<"free" | "pro", string>>({ free: "", pro: "" });
  const [dep, setDep] = useState<Record<"free" | "pro", string>>({ free: "", pro: "" });
  const [chains, setChains] = useState<Record<string, { enabled: boolean; rpcUrl: string; explorer: string }>>({});
  const [msg, setMsg] = useState<Record<string, Msg>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const fill = useCallback((j: View) => {
    setV(j);
    setSite(j.site);
    const l = (p: "free" | "pro") => Object.fromEntries(Object.keys(j.features).map((f) => [f, j.limits[p][f] === null ? "" : String(j.limits[p][f])]));
    setLim({ free: l("free"), pro: l("pro") });
    setMon({ free: String(j.monitors.free), pro: String(j.monitors.pro) });
    setDep({ free: String(j.deployments.free), pro: String(j.deployments.pro) });
    setChains(Object.fromEntries(j.chains.map((c) => [c.key, { enabled: c.enabled, rpcUrl: c.rpcUrl === c.defaultRpcUrl ? "" : c.rpcUrl, explorer: c.explorer === c.defaultExplorer ? "" : c.explorer }])));
  }, []);

  useEffect(() => {
    api<View>("/api/admin/settings").then(fill).catch((e: Error) => setError(e.message));
  }, [fill]);

  async function save(section: string, body: unknown) {
    setBusy(section);
    setMsg((m) => ({ ...m, [section]: null }));
    try {
      fill(await api<View>("/api/admin/settings", { method: "PUT", body }));
      setMsg((m) => ({ ...m, [section]: { ok: true, text: "Saved. Live within about 10 seconds." } }));
    } catch (e) {
      setMsg((m) => ({ ...m, [section]: { ok: false, text: e instanceof Error ? e.message : "Couldn't save." } }));
    } finally {
      setBusy(null);
    }
  }

  if (error) return <p role="alert" className="mt-4 text-[13px] text-[var(--danger-text)]">{error}</p>;
  if (!v || !site || !lim) return <p className="mt-4 text-[12px] text-[var(--text-tertiary)]">Loading…</p>;

  const saveLimits = () => {
    const planLimits: Record<string, Record<string, number | null>> = { free: {}, pro: {} };
    for (const p of ["free", "pro"] as const)
      for (const f of Object.keys(v.features)) {
        const raw = lim[p][f].trim();
        const val = raw === "" ? null : Number(raw);
        if (val !== v.defaults.limits[p][f]) planLimits[p][f] = val; // only what differs from the built-in numbers
      }
    const diff = (cur: Record<"free" | "pro", string>, def: Record<"free" | "pro", number>) => Object.fromEntries((["free", "pro"] as const).filter((p) => Number(cur[p]) !== def[p]).map((p) => [p, Number(cur[p])]));
    void save("limits", { planLimits, monitorLimits: diff(mon, v.defaults.monitors), deploymentLimits: diff(dep, v.defaults.deployments) });
  };
  const saveChains = () => {
    const out: Record<string, { enabled?: boolean; rpcUrl?: string; explorer?: string }> = {};
    for (const c of v.chains) {
      const x = chains[c.key];
      const o: { enabled?: boolean; rpcUrl?: string; explorer?: string } = {};
      if (!x.enabled) o.enabled = false;
      if (x.rpcUrl.trim()) o.rpcUrl = x.rpcUrl.trim();
      if (x.explorer.trim()) o.explorer = x.explorer.trim();
      if (Object.keys(o).length) out[c.key] = o;
    }
    void save("chains", { chains: out });
  };

  const h2 = "text-[13px] font-semibold mb-1";
  const hint = "text-[11.5px] text-[var(--text-tertiary)] mb-2 leading-snug";
  return (
    <div className="mt-5 space-y-8" data-testid="settings-tab">
      <section aria-label="Site controls">
        <h2 className={h2}>Site controls</h2>
        <p className={hint}>These apply to everyone straight away. Admins are never locked out by maintenance mode.</p>
        <div className={`${card} p-4 space-y-3`}>
          <label className="flex items-center gap-2 text-[12.5px] text-[var(--text-primary)]">
            <input type="checkbox" data-testid="site-signups" checked={site.signupsOpen} onChange={(e) => setSite({ ...site, signupsOpen: e.target.checked })} />
            New sign-ups open <span className="text-[var(--text-tertiary)]">(turn off to stop new accounts; existing accounts still sign in)</span>
          </label>
          <label className="flex items-center gap-2 text-[12.5px] text-[var(--text-primary)]">
            <input type="checkbox" data-testid="site-maintenance" checked={site.maintenance} onChange={(e) => setSite({ ...site, maintenance: e.target.checked })} />
            Maintenance mode <span className="text-[var(--text-tertiary)]">(server features refuse everyone except admins, and a notice is shown)</span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-[12px] text-[var(--text-secondary)] flex-1 min-w-[240px]">
              Announcement banner (shown above every page; leave empty for none)
              <input data-testid="site-banner-text" maxLength={300} value={site.banner} onChange={(e) => setSite({ ...site, banner: e.target.value })} className={`${field} block w-full mt-1`} />
            </label>
            <label className="text-[12px] text-[var(--text-secondary)]">
              Style
              <select data-testid="site-banner-level" value={site.bannerLevel} onChange={(e) => setSite({ ...site, bannerLevel: e.target.value as "info" | "warning" })} className={`${field} block mt-1`}>
                <option value="info">Info</option>
                <option value="warning">Warning</option>
              </select>
            </label>
          </div>
          <div className="flex items-center gap-3">
            <button className={primary} disabled={busy === "site"} data-testid="save-site" onClick={() => void save("site", { site })}>
              Save site controls
            </button>
            <Status msg={msg.site ?? null} />
          </div>
        </div>
      </section>

      <section aria-label="Plan limits">
        <h2 className={h2}>Plan limits</h2>
        <p className={hint}>Monthly calls per feature. Leave a box empty for unlimited. Changes take effect for everyone, including people already signed in.</p>
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full" data-testid="limits-table">
            <thead>
              <tr className="border-b border-[var(--border-hairline)]">
                <th className={th}>Feature</th>
                <th className={th}>Free</th>
                <th className={th}>Pro</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(v.features).map(([f, label]) => (
                <tr key={f} className="border-b border-[var(--border-hairline)] last:border-0">
                  <td className={td}>{label}</td>
                  {(["free", "pro"] as const).map((p) => (
                    <td key={p} className={td}>
                      <input aria-label={`${label}, ${p}`} data-testid={`limit-${p}-${f}`} inputMode="numeric" placeholder="unlimited" value={lim[p][f]} onChange={(e) => setLim({ ...lim, [p]: { ...lim[p], [f]: e.target.value } })} className={`${field} w-28`} />
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="border-b border-[var(--border-hairline)]">
                <td className={td}>Monitors kept per account</td>
                {(["free", "pro"] as const).map((p) => (
                  <td key={p} className={td}>
                    <input aria-label={`Monitors, ${p}`} data-testid={`mon-${p}`} inputMode="numeric" value={mon[p]} onChange={(e) => setMon({ ...mon, [p]: e.target.value })} className={`${field} w-28`} />
                  </td>
                ))}
              </tr>
              <tr>
                <td className={td}>Deployments kept on the dashboard</td>
                {(["free", "pro"] as const).map((p) => (
                  <td key={p} className={td}>
                    <input aria-label={`Deployments, ${p}`} data-testid={`dep-${p}`} inputMode="numeric" value={dep[p]} onChange={(e) => setDep({ ...dep, [p]: e.target.value })} className={`${field} w-28`} />
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex items-center gap-3">
          <button className={primary} disabled={busy === "limits"} data-testid="save-limits" onClick={saveLimits}>
            Save limits
          </button>
          <Status msg={msg.limits ?? null} />
        </div>
      </section>

      <section aria-label="Chains">
        <h2 className={h2}>Chains and RPC addresses</h2>
        <p className={hint}>Switch a chain off to hide it and stop new monitors and dashboard entries on it. Set an RPC or explorer address to replace the built-in one (https and public only); leave empty to use the built-in.</p>
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full" data-testid="chains-table">
            <thead>
              <tr className="border-b border-[var(--border-hairline)]">
                <th className={th}>On</th>
                <th className={th}>Chain</th>
                <th className={th}>RPC address</th>
                <th className={th}>Explorer address</th>
              </tr>
            </thead>
            <tbody>
              {v.chains.map((c) => (
                <tr key={c.key} className="border-b border-[var(--border-hairline)] last:border-0">
                  <td className={td}>
                    <input type="checkbox" aria-label={`${c.label} enabled`} data-testid={`chain-on-${c.key}`} checked={chains[c.key].enabled} onChange={(e) => setChains({ ...chains, [c.key]: { ...chains[c.key], enabled: e.target.checked } })} />
                  </td>
                  <td className={`${td} text-[var(--text-primary)]`}>
                    {c.label}
                    {c.mainnet ? "" : " (test)"}
                  </td>
                  <td className={td}>
                    <input aria-label={`${c.label} RPC`} data-testid={`chain-rpc-${c.key}`} placeholder={c.defaultRpcUrl} value={chains[c.key].rpcUrl} onChange={(e) => setChains({ ...chains, [c.key]: { ...chains[c.key], rpcUrl: e.target.value } })} className={`${field} w-72 font-mono`} />
                  </td>
                  <td className={td}>
                    <input aria-label={`${c.label} explorer`} data-testid={`chain-explorer-${c.key}`} placeholder={c.defaultExplorer} value={chains[c.key].explorer} onChange={(e) => setChains({ ...chains, [c.key]: { ...chains[c.key], explorer: e.target.value } })} className={`${field} w-64 font-mono`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex items-center gap-3">
          <button className={primary} disabled={busy === "chains"} data-testid="save-chains" onClick={saveChains}>
            Save chains
          </button>
          <Status msg={msg.chains ?? null} />
        </div>
      </section>
      {v.updatedAt && (
        <p className="text-[11px] text-[var(--text-tertiary)]">
          Last saved {new Date(v.updatedAt).toLocaleString()} by <span className="font-mono">{v.updatedBy}</span>.
        </p>
      )}
    </div>
  );
}
