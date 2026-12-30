"use client";

<<<<<<< HEAD
<<<<<<< HEAD
import { AdSlot } from "@/components/ads/AdSlot";
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
import { useChainsVersion } from "@/lib/site-store";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Copy, ExternalLink, RefreshCw, Trash2 } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useAuthStore } from "@/lib/auth-store";
import { CHAINS, enabledChains } from "@/lib/chains";
import { addDeployment, fetchDeployments, removeDeployment, renameDeployment, type DeploymentList, type DeploymentRecord } from "@/lib/deployments";
import { readLive, type LiveStatus } from "@/lib/live-status";
import { BUILTIN_NETWORKS } from "@/lib/wallet-store";

const card = "rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4";
const input = "bg-[var(--bg-void)] border border-[var(--border-hairline)] rounded-md px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--accent-avax)] min-w-0";
const btn = "inline-flex items-center gap-1.5 text-[11.5px] px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-raised)] disabled:opacity-40";
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const SOL_EXPLORER = (a: string, n: string) => `https://explorer.solana.com/address/${a}${n === "devnet" ? "?cluster=devnet" : n === "testnet" ? "?cluster=testnet" : ""}`;
const explorer = (d: DeploymentRecord) => {
  if (d.family === "solana") return SOL_EXPLORER(d.address, d.network);
  const base = d.network === "custom" ? null : BUILTIN_NETWORKS[d.network]?.chain.blockExplorers?.default.url;
  return base ? `${base}/address/${d.address}` : null;
};

const WEBHOOK_KEY = "afb.webhook.v1";

/** One-click alerts: picks a sensible monitor for this deployment and asks only for where to send the alert. */
function WatchForm({ d, onDone, onError }: { d: DeploymentRecord; onDone: () => void; onError: (m: string) => void }) {
  const kinds = d.family === "solana"
    ? [{ id: "program", label: "Program upgrades, authority changes and closure" }]
    : [{ id: "control", label: "Ownership and upgrade changes" }, ...(d.abi ? [{ id: "events", label: "Every event (uses the saved ABI)" }] : [])];
  const [kind, setKind] = useState(kinds[0].id);
  const [hook, setHook] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => { try { setHook(window.localStorage.getItem(WEBHOOK_KEY) ?? ""); } catch { /* private mode */ } }, 0);
    return () => clearTimeout(t);
  }, []);
  return (
    <form
      className="mt-3 flex items-end gap-2 flex-wrap border-t border-[var(--border-hairline)] pt-3"
      data-testid="watch-form"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        fetch("/api/monitors", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: `${d.label ?? d.name}`.slice(0, 50),
            family: d.family,
            network: d.network,
            ...(d.network === "custom" ? { rpcUrl: d.rpcUrl, chainId: d.chainId } : {}),
            target: d.address,
            kind,
            params: kind === "events" ? { abi: d.abi } : {},
            webhook: hook.trim(),
          }),
        })
          .then(async (r) => {
            const b = (await r.json().catch(() => null)) as { error?: string } | null;
            if (!r.ok) throw new Error(b?.error ?? "Couldn't set up the alert.");
            try { window.localStorage.setItem(WEBHOOK_KEY, hook.trim()); } catch { /* private mode */ }
            onDone();
          })
          .catch((x) => onError(x.message))
          .finally(() => setBusy(false));
      }}
    >
      <label className="text-[11px] text-[var(--text-tertiary)]">Alert me about
        <select className={`${input} block mt-0.5`} value={kind} onChange={(e) => setKind(e.target.value)} data-testid="watch-kind">
          {kinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
      </label>
      <label className="text-[11px] text-[var(--text-tertiary)] flex-1 min-w-[220px]">Send it to (Slack, Discord or your own https address)
        <input className={`${input} block mt-0.5 w-full`} value={hook} onChange={(e) => setHook(e.target.value)} placeholder="https://hooks.slack.com/…" data-testid="watch-webhook" />
      </label>
      <button className={btn} type="submit" disabled={busy || !hook.trim()} data-testid="watch-submit">{busy ? "Setting up…" : "Start watching"}</button>
    </form>
  );
}

function Card({ d, watching, onChanged, onError }: { d: DeploymentRecord; watching: number; onChanged: () => void; onError: (m: string) => void }) {
  const [live, setLive] = useState<LiveStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(d.label ?? d.name);
  const [watchOpen, setWatchOpen] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    setLive(await readLive(d));
    setBusy(false);
  }, [d]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  const url = explorer(d);
  const stateColor = live?.state === "live" ? "var(--accent-signal)" : live?.state === "missing" ? "var(--accent-critical)" : "var(--text-tertiary)";

  return (
    <div className={card} data-testid={`dash-card-${d.address}`}>
      <div className="flex items-start gap-3 flex-wrap">
        <div className="min-w-0 flex-1">
          {renaming ? (
            <form
              className="flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                renameDeployment(d._id, name).then(() => { setRenaming(false); onChanged(); }).catch((x) => onError(x.message));
              }}
            >
              <input className={input} value={name} onChange={(e) => setName(e.target.value)} autoFocus data-testid="dash-rename-input" maxLength={60} />
              <button className={btn} type="submit" data-testid="dash-rename-save">Save</button>
            </form>
          ) : (
            <button className="text-[14px] font-semibold text-[var(--text-primary)] hover:underline text-left" onClick={() => setRenaming(true)} title="Rename" data-testid="dash-name">
              {d.label ?? d.name}
            </button>
          )}
          <div className="text-[11.5px] text-[var(--text-secondary)] mt-0.5 flex items-center gap-2 flex-wrap">
            <span>{d.networkLabel}</span>
            <span className="font-mono">{short(d.address)}</span>
            <button className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]" onClick={() => void navigator.clipboard?.writeText(d.address)} aria-label="Copy address"><Copy size={11} /></button>
            {url && <a className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]" href={url} target="_blank" rel="noreferrer" aria-label="Open in the explorer"><ExternalLink size={11} /></a>}
            <span className="text-[var(--text-tertiary)]">deployed {new Date(d.createdAt).toLocaleDateString()}</span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium" style={{ color: stateColor }} data-testid="dash-status">{busy && !live ? "Checking…" : live?.state === "live" ? "Live" : live?.state === "missing" ? "Not found" : live ? "Can't reach" : ""}</span>
          <button className={btn} onClick={() => void load()} disabled={busy} aria-label="Refresh" data-testid="dash-refresh"><RefreshCw size={11} className={busy ? "animate-spin" : ""} /></button>
          <button
            className={btn}
            aria-label="Remove from the dashboard"
            data-testid="dash-remove"
            onClick={() => {
              if (window.confirm(`Remove ${d.label ?? d.name} from your dashboard? The contract itself isn't affected.`)) removeDeployment(d._id).then(onChanged).catch((x) => onError(x.message));
            }}
          >
            <Trash2 size={11} />
          </button>
        </div>
      </div>
      {live?.note && <p className="mt-2 text-[11.5px] text-[var(--accent-warn)]" data-testid="dash-note">{live.note}</p>}
      {live && live.state !== "unreachable" && (
        <dl className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2 text-[11.5px]">
          {live.balance !== undefined && (
            <div><dt className="text-[var(--text-tertiary)]">Balance</dt><dd className="text-[var(--text-primary)] font-mono" data-testid="dash-balance">{live.balance} {live.symbol}</dd></div>
          )}
          {live.owner && <div><dt className="text-[var(--text-tertiary)]">Owner</dt><dd className="text-[var(--text-primary)] font-mono" data-testid="dash-owner">{short(live.owner)}</dd></div>}
          {live.token && <div><dt className="text-[var(--text-tertiary)]">Token</dt><dd className="text-[var(--text-primary)]" data-testid="dash-token">{live.token.name} ({live.token.symbol}) · supply {live.token.supply}</dd></div>}
          {live.proxyOf && <div><dt className="text-[var(--text-tertiary)]">Proxy for</dt><dd className="text-[var(--text-primary)] font-mono" data-testid="dash-proxy">{short(live.proxyOf)}</dd></div>}
          {d.family === "solana" && live.state === "live" && (
            <>
              <div><dt className="text-[var(--text-tertiary)]">Upgrade authority</dt><dd className="text-[var(--text-primary)] font-mono" data-testid="dash-authority">{live.authority ? short(live.authority) : "none (immutable)"}</dd></div>
              <div><dt className="text-[var(--text-tertiary)]">Program size</dt><dd className="text-[var(--text-primary)]">{live.sizeBytes?.toLocaleString()} bytes</dd></div>
              <div><dt className="text-[var(--text-tertiary)]">Last deployed</dt><dd className="text-[var(--text-primary)]">slot {live.lastDeploySlot?.toLocaleString()}</dd></div>
            </>
          )}
          <div><dt className="text-[var(--text-tertiary)]">Monitors</dt><dd className="text-[var(--text-primary)]" data-testid="dash-watching">{watching ? `${watching} watching` : "none yet"}</dd></div>
        </dl>
      )}
      {live?.state === "live" && (
        <div className="mt-2">
          <button className={btn} onClick={() => setWatchOpen((v) => !v)} data-testid="watch-open">{watchOpen ? "Cancel" : watching ? "Add another alert" : "Watch this"}</button>
          {watchOpen && <WatchForm d={d} onError={onError} onDone={() => { setWatchOpen(false); onChanged(); }} />}
        </div>
      )}
    </div>
  );
}

function AddForm({ onAdded, onError }: { onAdded: () => void; onError: (m: string) => void }) {
  useChainsVersion();
  const [family, setFamily] = useState<"evm" | "solana">("evm");
  const [network, setNetwork] = useState(CHAINS[0]?.key ?? "fuji");
  const [address, setAddress] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className={`${card} flex items-end gap-2 flex-wrap`}
      data-testid="dash-add"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        const c = CHAINS.find((x) => x.key === network);
        addDeployment({ family, network: family === "evm" ? network : network === "testnet" ? "testnet" : "devnet", networkLabel: family === "evm" ? (c?.label ?? network) : network === "testnet" ? "Testnet" : "Devnet", address: address.trim(), name: name.trim() || (family === "evm" ? "Contract" : "Program") })
          .then(() => { setAddress(""); setName(""); onAdded(); })
          .catch((x) => onError(x.message))
          .finally(() => setBusy(false));
      }}
    >
      <label className="text-[11px] text-[var(--text-tertiary)]">Chain
        <select className={`${input} block mt-0.5`} value={family} onChange={(e) => { setFamily(e.target.value as "evm" | "solana"); setNetwork(e.target.value === "evm" ? (CHAINS[0]?.key ?? "fuji") : "devnet"); }} data-testid="dash-add-family">
          <option value="evm">EVM</option>
          <option value="solana">Solana</option>
        </select>
      </label>
      <label className="text-[11px] text-[var(--text-tertiary)]">Network
        <select className={`${input} block mt-0.5`} value={network} onChange={(e) => setNetwork(e.target.value)} data-testid="dash-add-network">
          {family === "evm" ? enabledChains().map((c) => <option key={c.key} value={c.key}>{c.label}</option>) : (<><option value="devnet">Devnet</option><option value="testnet">Testnet</option></>)}
        </select>
      </label>
      <label className="text-[11px] text-[var(--text-tertiary)] flex-1 min-w-[200px]">{family === "evm" ? "Contract address" : "Program id"}
        <input className={`${input} block mt-0.5 w-full font-mono`} value={address} onChange={(e) => setAddress(e.target.value)} placeholder={family === "evm" ? "0x…" : "Base58 program id"} spellCheck={false} data-testid="dash-add-address" />
      </label>
      <label className="text-[11px] text-[var(--text-tertiary)]">Name
        <input className={`${input} block mt-0.5 w-40`} value={name} onChange={(e) => setName(e.target.value)} placeholder="Optional" maxLength={64} data-testid="dash-add-name" />
      </label>
      <button className={btn} type="submit" disabled={busy || !address.trim()} data-testid="dash-add-submit">Add</button>
    </form>
  );
}

export function DashboardView() {
  const { configured, address, ready, init } = useAuthStore();
  const [data, setData] = useState<DeploymentList | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchDeployments());
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your deployments.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void init();
  }, [init]);
  useEffect(() => {
    if (!ready || !configured || !address) return;
    const t = setTimeout(() => void reload(), 0);
    return () => clearTimeout(t);
  }, [ready, configured, address, reload]);
  const list = useMemo(() => data?.deployments ?? [], [data]);

  return (
    <div className="min-h-screen bg-[var(--bg-void)] text-[var(--text-primary)]">
      <header className="flex items-center gap-3 px-4 sm:px-6 h-12 border-b border-[var(--border-hairline)]">
        <Link href="/" className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"><ArrowLeft size={13} /> Back to the builder</Link>
        <div className="flex-1" />
        <ThemeToggle />
      </header>
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-4" data-testid="dashboard">
        <div className="flex items-baseline gap-3">
          <h1 className="text-[18px] font-semibold">Your deployments</h1>
          {data && <span className="text-[11.5px] text-[var(--text-tertiary)]" data-testid="dash-limit">{list.length} of {data.limit}</span>}
        </div>
        {!ready ? (
          <p className="text-[12px] text-[var(--text-tertiary)]">Loading…</p>
        ) : !configured || !address ? (
          <div className={card} data-testid="dash-signin">
            <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
              {configured ? "Sign in to see what you've deployed. Contracts and programs you deploy while signed in are added here automatically." : "Accounts aren't enabled on this server, so there is no dashboard to keep."}
            </p>
            <Link href="/" className={`${btn} mt-3`}>Go to sign in</Link>
          </div>
        ) : (
          <>
            {error && <p role="alert" className="text-[12px] text-[var(--accent-critical)]" data-testid="dash-error">{error}</p>}
            {loading && !data && <p className="text-[12px] text-[var(--text-tertiary)]">Loading…</p>}
            {data && list.length === 0 && (
              <p className={`${card} text-[12.5px] text-[var(--text-secondary)]`} data-testid="dash-empty">Nothing here yet. Deploy a contract or program while signed in, or add one you deployed elsewhere below.</p>
            )}
            <div className="space-y-3" data-testid="dash-list">
              {list.map((d) => (
                <Card key={d._id} d={d} watching={data?.watching[d.address.toLowerCase()] ?? 0} onChanged={() => void reload()} onError={setError} />
              ))}
            </div>
            <AddForm onAdded={() => void reload()} onError={setError} />
            <AdSlot placement="dashboard" className="mt-8" />
          </>
        )}
      </main>
    </div>
  );
}
