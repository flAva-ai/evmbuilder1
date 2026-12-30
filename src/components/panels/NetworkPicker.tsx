"use client";

import { useChainsVersion } from "@/lib/site-store";
import { useState } from "react";
import { Plus, X, Loader2, CheckCircle2 } from "lucide-react";
import { useWalletStore, BUILTIN_NETWORKS, buildCustomNetwork } from "@/lib/wallet-store";
import { enabledChains, FAMILY_LABEL } from "@/lib/chains";

interface Props {
  disabled?: boolean;
  /** Called after the user picks or adds a network, so the panel can reset its deploy state. */
  onChange: () => void;
}

const field =
  "w-full bg-[var(--bg-base)] border border-[var(--border-hairline)] focus:border-[var(--border-strong)] rounded px-2 py-1.5 text-[12px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]";

/** Asks the RPC for its chain id. Browsers block some RPCs (CORS), so a failure is a hint, not an error. */
async function probeRpc(url: string, expected: number): Promise<{ ok: boolean; message: string }> {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 6000);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
      signal: ctl.signal,
    });
    clearTimeout(t);
    const json = (await res.json()) as { result?: string };
    if (typeof json.result !== "string") return { ok: false, message: "The RPC answered, but not like an EVM node." };
    const got = parseInt(json.result, 16);
    return got === expected
      ? { ok: true, message: `RPC reachable, chain ID ${got} matches.` }
      : { ok: false, message: `That RPC reports chain ID ${got}, not ${expected}. Check both values.` };
  } catch {
    return { ok: false, message: "Couldn't reach the RPC from the browser (it may block web pages). Your wallet can still use it." };
  }
}

export function NetworkPicker({ disabled, onChange }: Props) {
  useChainsVersion();
  const network = useWalletStore((s) => s.network);
  const customNetworks = useWalletStore((s) => s.customNetworks);
  const setNetwork = useWalletStore((s) => s.setNetwork);
  const addCustomNetwork = useWalletStore((s) => s.addCustomNetwork);
  const removeCustomNetwork = useWalletStore((s) => s.removeCustomNetwork);

  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", rpcUrl: "", chainId: "", symbol: "", explorerUrl: "", mainnet: true });
  const [error, setError] = useState<string | null>(null);
  const [probe, setProbe] = useState<{ busy: boolean; ok?: boolean; message?: string }>({ busy: false });

  // Avalanche stays one click away; any other chain shows up here once chosen from "More chains".
  const home = ["fuji", "avalanche-mainnet"];
  const shown = [...home, ...(home.includes(network) || !BUILTIN_NETWORKS[network] ? [] : [network])];
  const all = [...shown.map((k) => BUILTIN_NETWORKS[k]), ...customNetworks];
  const others = enabledChains().filter((c) => !shown.includes(c.key));
  const set = (k: keyof typeof form, v: string | boolean) => {
    setForm((f) => ({ ...f, [k]: v }));
    setProbe({ busy: false });
  };

  async function testRpc() {
    const built = buildCustomNetwork(form);
    if (!built.ok) return setError(built.error);
    setError(null);
    setProbe({ busy: true });
    const r = await probeRpc(built.network.chain.rpcUrls.default.http[0], built.network.chain.id);
    setProbe({ busy: false, ...r });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = addCustomNetwork(form);
    if (!res.ok) return setError(res.error);
    setError(null);
    setAdding(false);
    setForm({ name: "", rpcUrl: "", chainId: "", symbol: "", explorerUrl: "", mainnet: true });
    setProbe({ busy: false });
    onChange();
  }

  return (
    <div>
      <div role="radiogroup" aria-label="Network" className="flex flex-wrap items-center gap-1.5">
        <div className="inline-flex flex-wrap rounded-md border border-[var(--border-hairline)] p-0.5 bg-[var(--bg-raised)]">
          {all.map((n) => (
            <span key={n.key} className="inline-flex items-center">
              <button
                role="radio"
                aria-checked={network === n.key}
                disabled={disabled}
                onClick={() => {
                  setNetwork(n.key);
                  onChange();
                }}
                className={`text-[11.5px] font-medium px-3 py-1 rounded transition-colors ${
                  network === n.key
                    ? n.mainnet
                      ? "bg-[var(--accent-avax)] text-white"
                      : "bg-[var(--bg-void)] text-[var(--text-primary)]"
                    : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {n.label}
                {n.custom && <span className="ml-1 text-[9px] uppercase opacity-70">L1</span>}
              </button>
              {n.custom && (
                <button
                  aria-label={`Remove ${n.label}`}
                  disabled={disabled}
                  onClick={() => {
                    removeCustomNetwork(n.key);
                    onChange();
                  }}
                  className="p-1 -ml-1 mr-0.5 text-[var(--text-tertiary)] hover:text-[var(--danger-text)]"
                >
                  <X size={11} />
                </button>
              )}
            </span>
          ))}
        </div>
        {others.length > 0 && (
          <select
            aria-label="More EVM chains"
            value=""
            disabled={disabled}
            onChange={(e) => {
              if (!e.target.value) return;
              setNetwork(e.target.value);
              onChange();
            }}
            className="text-[11.5px] bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md px-2 py-1.5 text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
          >
            <option value="">More chains…</option>
            {(["Testnets", "Mainnets"] as const).map((group) => (
              <optgroup key={group} label={group}>
                {others
                  .filter((c) => c.mainnet === (group === "Mainnets"))
                  .map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label} ({FAMILY_LABEL[c.family]})
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        )}
        <button
          onClick={() => setAdding((a) => !a)}
          disabled={disabled}
          aria-expanded={adding}
          className="flex items-center gap-1 text-[11.5px] text-[var(--accent-signal)] hover:underline px-1.5 py-1"
        >
          <Plus size={12} /> Add your L1
        </button>
      </div>

      {adding && (
        <form onSubmit={submit} className="mt-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-3 space-y-2.5">
          <p className="text-[11px] text-[var(--text-tertiary)] leading-snug">
            Any Avalanche L1 (or other EVM chain) with an RPC endpoint. Get these from your L1&apos;s docs or the Avalanche CLI.
            Settings stay in this browser.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <label className="col-span-2 text-[10.5px] text-[var(--text-secondary)]">
              Network name
              <input className={field} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="My Game L1" maxLength={40} />
            </label>
            <label className="col-span-2 text-[10.5px] text-[var(--text-secondary)]">
              RPC URL
              <input className={`${field} font-mono`} value={form.rpcUrl} onChange={(e) => set("rpcUrl", e.target.value)} placeholder="https://…/ext/bc/<blockchainID>/rpc" inputMode="url" autoCapitalize="off" spellCheck={false} />
            </label>
            <label className="text-[10.5px] text-[var(--text-secondary)]">
              Chain ID
              <input className={`${field} font-mono`} value={form.chainId} onChange={(e) => set("chainId", e.target.value)} placeholder="12345" inputMode="numeric" />
            </label>
            <label className="text-[10.5px] text-[var(--text-secondary)]">
              Gas token symbol
              <input className={field} value={form.symbol} onChange={(e) => set("symbol", e.target.value)} placeholder="AVAX" maxLength={11} />
            </label>
            <label className="col-span-2 text-[10.5px] text-[var(--text-secondary)]">
              Explorer URL <span className="text-[var(--text-tertiary)]">(optional)</span>
              <input className={`${field} font-mono`} value={form.explorerUrl} onChange={(e) => set("explorerUrl", e.target.value)} placeholder="https://explorer.example.com" inputMode="url" spellCheck={false} />
            </label>
          </div>
          <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
            <input type="checkbox" checked={form.mainnet} onChange={(e) => set("mainnet", e.target.checked)} />
            Real funds on this L1 (asks for confirmation before deploying)
          </label>
          {error && <p role="alert" className="text-[11px] text-[var(--danger-text)]">{error}</p>}
          {probe.message && (
            <p className={`text-[11px] flex items-start gap-1 ${probe.ok ? "text-[var(--accent-signal)]" : "text-[var(--accent-warn)]"}`}>
              {probe.ok && <CheckCircle2 size={11} className="mt-0.5 shrink-0" />}
              {probe.message}
            </p>
          )}
          <div className="flex items-center gap-2">
            <button type="submit" className="text-[11.5px] font-medium px-3 py-1.5 rounded-md bg-[var(--accent-avax)] text-white hover:bg-[var(--accent-avax)]/85">
              Add and select
            </button>
            <button type="button" onClick={testRpc} disabled={probe.busy} className="flex items-center gap-1.5 text-[11.5px] px-3 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] disabled:opacity-50">
              {probe.busy && <Loader2 size={11} className="animate-spin" />}
              Test RPC
            </button>
            <button type="button" onClick={() => { setAdding(false); setError(null); }} className="text-[11.5px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] px-2">
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
