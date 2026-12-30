"use client";

import { useChainsVersion } from "@/lib/site-store";
import { useCallback, useEffect, useState } from "react";
import { Bell, Play, Trash2 } from "lucide-react";
import { guardedFetch } from "@/lib/api-client";
import { useAuthStore } from "@/lib/auth-store";
import { enabledChains } from "@/lib/chains";
import type { AlertDoc, MonitorDoc, MonitorKind } from "@/server/flow-db";
import { Busy, Note, btnCls, inputCls, label, primaryBtn } from "./parts";

const KINDS: Record<"evm" | "solana", { id: MonitorKind; text: string; hint: string }[]> = {
  evm: [
    { id: "events", text: "Events", hint: "Any new event the contract emits (optionally only some)" },
    { id: "control", text: "Upgrade or owner change", hint: "The implementation, proxy admin or owner() changes" },
    { id: "balance", text: "Balance", hint: "The contract's native balance crosses a level" },
  ],
  solana: [
    { id: "program", text: "Program authority or redeploy", hint: "The upgrade authority changes or the program is redeployed" },
    { id: "balance", text: "Balance", hint: "The account's SOL balance crosses a level" },
    { id: "activity", text: "Activity", hint: "New transactions involving the address" },
  ],
};
const CLUSTERS = ["devnet", "testnet", "mainnet"];
const when = (t?: number) => (t ? new Date(t).toLocaleString() : "not yet");

/** Watches a contract or program and posts to a Slack, Discord or custom webhook when something changes. */
export function Monitor({ family, defaultTarget = "", defaultNetwork }: { family: "evm" | "solana"; defaultTarget?: string; defaultNetwork?: string }) {
  useChainsVersion();
  const { address: signedIn, configured } = useAuthStore();
  const [monitors, setMonitors] = useState<MonitorDoc[]>([]);
  const [alerts, setAlerts] = useState<AlertDoc[]>([]);
  const [limit, setLimit] = useState(0);
  const [loadErr, setLoadErr] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [okMsg, setOkMsg] = useState("");

  const [name, setName] = useState("");
  const [network, setNetwork] = useState(defaultNetwork ?? (family === "evm" ? "fuji" : "devnet"));
  const [rpcUrl, setRpcUrl] = useState("");
  const [chainId, setChainId] = useState("");
  const [target, setTarget] = useState(defaultTarget);
  const [kind, setKind] = useState<MonitorKind>(KINDS[family][0].id);
  const [abi, setAbi] = useState("");
  const [eventNames, setEventNames] = useState("");
  const [threshold, setThreshold] = useState("");
  const [direction, setDirection] = useState<"below" | "above">("below");
  const [failedOnly, setFailedOnly] = useState(false);
  const [webhook, setWebhook] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await guardedFetch("/api/monitors");
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Couldn't load your monitors.");
      setMonitors(j.monitors);
      setAlerts(j.alerts);
      setLimit(j.limit);
      setLoadErr("");
    } catch (e) {
      setLoadErr(e instanceof Error ? e.message : "Couldn't load your monitors.");
    }
  }, []);

  useEffect(() => {
    if (!configured || !signedIn) return;
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [configured, signedIn, load]);

  async function call(path: string, init?: RequestInit) {
    const res = await guardedFetch(path, { headers: { "Content-Type": "application/json" }, ...init });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error ?? "Something went wrong.");
    return j;
  }

  async function create() {
    setErr("");
    setOkMsg("");
    setBusy("Saving…");
    try {
      await call("/api/monitors", {
        method: "POST",
        body: JSON.stringify({
          name, family, network, rpcUrl, chainId: Number(chainId), target: target.trim(), kind, webhook: webhook.trim(),
          params: { abi, events: eventNames.split(",").map((s) => s.trim()).filter(Boolean), threshold, direction, failedOnly },
        }),
      });
      setOkMsg("Monitor added. The first check records the current state, and alerts follow changes after that.");
      setName("");
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy("");
    }
  }

  async function act(label: string, fn: () => Promise<unknown>) {
    setErr("");
    setOkMsg("");
    setBusy(label);
    try {
      await fn();
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy("");
    }
  }

  if (!configured) return <Note tone="warn" testid="mon-needs-accounts">Monitoring runs on the server and needs accounts to be enabled (MongoDB and AUTH_SECRET). It isn&apos;t available on this server.</Note>;
  if (!signedIn) return <Note tone="info" testid="mon-signin">Sign in with your wallet to set up monitoring.</Note>;

  const dirText = kind === "balance" ? (family === "evm" ? "native token" : "SOL") : "";
  return (
    <div className="space-y-5" data-testid="monitor">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        Get a message in Slack, Discord or your own webhook when something happens to a deployed {family === "evm" ? "contract" : "program"}. The server checks on a schedule (and when you press Check now), compares with the last state it saw, and only sends changes.
      </p>
      {loadErr && <Note tone="error" testid="mon-load-error">{loadErr}</Note>}

      <div className="space-y-3 rounded-lg border border-[var(--border-hairline)] p-3.5">
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <div className={label}>Name</div>
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Treasury upgrades" data-testid="mon-name" />
          </div>
          <div>
            <div className={label}>Network</div>
            <select className={inputCls} value={network} onChange={(e) => setNetwork(e.target.value)} data-testid="mon-network">
              {family === "evm" ? (
                <>
                  {enabledChains().map((c) => (
                    <option key={c.key} value={c.key}>{c.label}</option>
                  ))}
                  <option value="custom">Your own network (RPC)</option>
                </>
              ) : (
                CLUSTERS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))
              )}
            </select>
          </div>
        </div>
        {network === "custom" && (
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <div className={label}>Public RPC address</div>
              <input className={inputCls} value={rpcUrl} onChange={(e) => setRpcUrl(e.target.value)} placeholder="https://…" data-testid="mon-rpc" />
            </div>
            <div>
              <div className={label}>Chain id</div>
              <input className={inputCls} value={chainId} onChange={(e) => setChainId(e.target.value)} placeholder="12345" data-testid="mon-chainid" />
            </div>
          </div>
        )}
        <div>
          <div className={label}>{family === "evm" ? "Contract address" : "Program or account address"}</div>
          <input className={inputCls} value={target} onChange={(e) => setTarget(e.target.value)} placeholder={family === "evm" ? "0x…" : "base58 address"} data-testid="mon-target" />
        </div>
        <div>
          <div className={label}>Watch for</div>
          <div className="flex flex-wrap gap-1.5">
            {KINDS[family].map((k) => (
              <button key={k.id} className={`${btnCls} ${kind === k.id ? "!border-[var(--border-strong)] !text-[var(--text-primary)]" : ""}`} onClick={() => setKind(k.id)} title={k.hint} data-testid={`mon-kind-${k.id}`}>{k.text}</button>
            ))}
          </div>
          <p className="text-[10.5px] text-[var(--text-tertiary)] mt-1">{KINDS[family].find((k) => k.id === kind)?.hint}</p>
        </div>
        {kind === "events" && (
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <div className={label}>Only these events (optional)</div>
              <input className={inputCls} value={eventNames} onChange={(e) => setEventNames(e.target.value)} placeholder="Transfer, OwnershipTransferred" data-testid="mon-events" />
            </div>
            <div>
              <div className={label}>ABI (optional, to read event names and values)</div>
              <input className={inputCls} value={abi} onChange={(e) => setAbi(e.target.value)} placeholder="[ … ]" data-testid="mon-abi" />
            </div>
          </div>
        )}
        {kind === "balance" && (
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <div className={label}>Alert when it goes</div>
              <select className={inputCls} value={direction} onChange={(e) => setDirection(e.target.value as "below" | "above")} data-testid="mon-direction">
                <option value="below">below</option>
                <option value="above">above</option>
              </select>
            </div>
            <div>
              <div className={label}>Level ({dirText})</div>
              <input className={inputCls} value={threshold} onChange={(e) => setThreshold(e.target.value)} placeholder="1.5" data-testid="mon-threshold" />
            </div>
          </div>
        )}
        {kind === "activity" && (
          <label className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
            <input type="checkbox" checked={failedOnly} onChange={(e) => setFailedOnly(e.target.checked)} data-testid="mon-failed" /> Only failed transactions
          </label>
        )}
        <div>
          <div className={label}>Webhook address</div>
          <div className="flex gap-2">
            <input className={inputCls} value={webhook} onChange={(e) => setWebhook(e.target.value)} placeholder="https://hooks.slack.com/… or https://discord.com/api/webhooks/…" data-testid="mon-webhook" />
            <button className={btnCls} disabled={!!busy || !webhook} onClick={() => void act("Sending a test…", async () => { await call("/api/monitors/test", { method: "POST", body: JSON.stringify({ webhook: webhook.trim() }) }); setOkMsg("Test message sent."); })} data-testid="mon-test">Send test</button>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button className={primaryBtn} disabled={!!busy || !target || !webhook} onClick={() => void create()} data-testid="mon-add"><Bell size={13} /> Start monitoring</button>
          {busy && <Busy>{busy}</Busy>}
          <span className="text-[11px] text-[var(--text-tertiary)]">{monitors.length} of {limit} monitors used</span>
        </div>
        {okMsg && <Note tone="ok" testid="mon-ok">{okMsg}</Note>}
        {err && <Note tone="error" testid="mon-error">{err}</Note>}
      </div>

      <div className="space-y-2" data-testid="mon-list">
        <div className={label}>Your monitors</div>
        {monitors.length === 0 && <p className="text-[12px] text-[var(--text-tertiary)]">None yet.</p>}
        {monitors.map((m) => (
          <div key={m._id} className="rounded-lg border border-[var(--border-hairline)] px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1" data-testid={`mon-row-${m.name}`}>
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] text-[var(--text-primary)]">{m.name} <span className="text-[var(--text-tertiary)]">· {KINDS[m.family].find((k) => k.id === m.kind)?.text} · {m.network}</span></div>
              <div className="text-[10.5px] text-[var(--text-tertiary)] font-mono truncate">{m.target}</div>
              <div className="text-[10.5px]" style={{ color: m.state.lastError ? "var(--accent-critical)" : "var(--text-tertiary)" }} data-testid="mon-status">
                {m.state.lastError ? `Last check failed: ${m.state.lastError}` : `Last checked ${when(m.state.lastRunAt)}`}{!m.enabled && " · paused"}
              </div>
            </div>
            <button className={btnCls} disabled={!!busy} onClick={() => void act("Checking…", async () => { const r = await call(`/api/monitors/${m._id}/check`, { method: "POST" }); setOkMsg(r.error ? "" : r.alerts ? `${r.alerts} alert${r.alerts === 1 ? "" : "s"} sent.` : "Checked. Nothing new."); if (r.error) setErr(r.error); })} data-testid={`mon-check-${m.name}`}><Play size={11} /> Check now</button>
            <button className={btnCls} disabled={!!busy} onClick={() => void act("Saving…", () => call(`/api/monitors/${m._id}`, { method: "PATCH", body: JSON.stringify({ enabled: !m.enabled }) }))} data-testid={`mon-toggle-${m.name}`}>{m.enabled ? "Pause" : "Resume"}</button>
            <button className={btnCls} disabled={!!busy} onClick={() => void act("Deleting…", () => call(`/api/monitors/${m._id}`, { method: "DELETE" }))} aria-label={`Delete ${m.name}`} data-testid={`mon-delete-${m.name}`}><Trash2 size={11} /></button>
          </div>
        ))}
      </div>

      <div className="space-y-2" data-testid="mon-alerts">
        <div className={label}>Recent alerts</div>
        {alerts.length === 0 && <p className="text-[12px] text-[var(--text-tertiary)]">No alerts yet.</p>}
        {alerts.map((a) => (
          <div key={a._id} className="text-[11.5px] text-[var(--text-secondary)] border-l-2 pl-2.5" style={{ borderColor: a.delivered ? "var(--accent-signal)" : "var(--accent-critical)" }} data-testid="mon-alert">
            <span className="text-[var(--text-tertiary)]">{when(a.at)} · {a.monitorName}</span>
            <div>{a.message}{a.link && <> <a className="underline" href={a.link} target="_blank" rel="noreferrer">view</a></>}</div>
            {!a.delivered && <div className="text-[var(--accent-critical)]">Not delivered: {a.deliveryError}</div>}
          </div>
        ))}
      </div>
      <p className="text-[10.5px] text-[var(--text-tertiary)]">Checks run on the server&apos;s schedule, so an alert can arrive minutes after the change, not instantly. A webhook address is a secret: anyone who has it can post to your channel.</p>
    </div>
  );
}
