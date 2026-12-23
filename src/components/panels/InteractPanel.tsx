"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, FlaskConical, Loader2, Play, Send, Wallet } from "lucide-react";
import { isAddress, parseEventLogs, type Abi } from "viem";
import { explorerUrl, getViemPublicClient, getViemWalletClient, resolveNetwork, useWalletStore } from "@/lib/wallet-store";
import { abiFunctions, formatResult, formatValue, friendlyError, parseAbiText, parseAmount, parseArgs, type AbiFn } from "@/lib/evm/interact";
import { feeEstimate } from "@/lib/evm/simulate";
import { useInteractStore } from "@/lib/evm/interact-store";
import { NetworkPicker } from "./NetworkPicker";

const input =
  "flex-1 min-w-0 text-[11.5px] font-mono bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md px-2 py-1 text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]";
const label = "text-[10px] uppercase tracking-wide text-[var(--text-tertiary)] mb-1.5";
const smallBtn =
  "flex items-center gap-1.5 text-[11.5px] font-medium px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors";

interface Loaded {
  address: `0x${string}`;
  abi: Abi;
  network: string;
}

interface Ctx extends Loaded {
  wallet: `0x${string}` | null;
  onNetwork: boolean;
  sendBlocked: string | null;
  explorer: string | null;
  symbol: string;
}

type Call =
  | { status: "idle" }
  | { status: "busy"; what: string }
  | { status: "ok"; text: string; extra?: string[]; hash?: string }
  | { status: "error"; text: string; extra?: string[] };

function ArgFields({ fn, values, setValues, disabled }: { fn: AbiFn; values: string[]; setValues: (v: string[]) => void; disabled?: boolean }) {
  return (
    <div className="space-y-1.5">
      {fn.inputs.map((p, i) => (
        <div key={i} className="flex items-center gap-2">
          <label className="text-[11px] font-mono text-[var(--text-tertiary)] w-28 shrink-0 truncate" title={`${p.name} ${p.type}`}>
            {p.name || `arg${i + 1}`}
            <span className="text-[var(--text-tertiary)]/60"> {p.type.startsWith("tuple") ? "tuple" + p.type.slice(5) : p.type}</span>
          </label>
          <input
            className={input}
            value={values[i] ?? ""}
            disabled={disabled}
            aria-label={`${fn.name} ${p.name || `arg${i + 1}`}`}
            placeholder={p.type.endsWith("]") ? "[1, 2, 3]" : p.type === "tuple" ? '{"field": 1}' : p.type}
            onChange={(e) => {
              const next = [...values];
              next[i] = e.target.value;
              setValues(next);
            }}
          />
        </div>
      ))}
    </div>
  );
}

function ReadCard({ fn, ctx, auto }: { fn: AbiFn; ctx: Ctx; auto: boolean }) {
  const [values, setValues] = useState<string[]>([]);
  const [call, setCall] = useState<Call>(auto ? { status: "busy", what: "Reading…" } : { status: "idle" });

  async function read(args: unknown[]): Promise<Call> {
    try {
      const result = await getViemPublicClient(ctx.network).readContract({ address: ctx.address, abi: ctx.abi, functionName: fn.name, args } as never);
      return { status: "ok", text: formatResult(fn.outputs, result) };
    } catch (e) {
      return { status: "error", text: friendlyError(e) };
    }
  }

  // Functions with no inputs (name, symbol, totalSupply, owner…) are read as soon as the contract loads.
  useEffect(() => {
    if (!auto) return;
    let cancelled = false;
    void read([]).then((r) => {
      if (!cancelled) setCall(r);
    });
    return () => {
      cancelled = true;
    };
    // Runs once per card; the card is re-created when the contract or network changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run() {
    let args: unknown[];
    try {
      args = parseArgs(fn, values);
    } catch (e) {
      setCall({ status: "error", text: (e as Error).message });
      return;
    }
    setCall({ status: "busy", what: "Reading…" });
    setCall(await read(args));
  }

  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3 py-2.5" data-testid="read-card" data-fn={fn.signature}>
      <div className="flex items-center gap-2">
        <span className="text-[12px] font-mono font-medium text-[var(--text-primary)] truncate">{fn.name}</span>
        <span className="text-[10px] text-[var(--text-tertiary)]">{fn.stateMutability}</span>
        <div className="flex-1" />
        <button className={smallBtn} onClick={() => void run()} disabled={call.status === "busy"} aria-label={`Query ${fn.name}`}>
          {call.status === "busy" ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
          Query
        </button>
      </div>
      {fn.inputs.length > 0 && (
        <div className="mt-2">
          <ArgFields fn={fn} values={values} setValues={setValues} />
        </div>
      )}
      {call.status === "ok" && (
        <pre className="mt-2 text-[11.5px] font-mono text-[var(--accent-signal)] whitespace-pre-wrap break-all" data-testid="read-result">{call.text}</pre>
      )}
      {call.status === "error" && <p className="mt-2 text-[11.5px] text-[var(--accent-critical)] whitespace-pre-wrap" data-testid="read-error">{call.text}</p>}
    </div>
  );
}

function WriteCard({ fn, ctx }: { fn: AbiFn; ctx: Ctx }) {
  const [values, setValues] = useState<string[]>([]);
  const [value, setValue] = useState("");
  const [call, setCall] = useState<Call>({ status: "idle" });
  const [warnedKey, setWarnedKey] = useState<string | null>(null);
  const payable = fn.stateMutability === "payable";
  const busy = call.status === "busy";

  function prepare(): { args: unknown[]; value?: bigint } | null {
    try {
      const args = parseArgs(fn, values);
      return { args, value: payable && value.trim() ? parseAmount(value) : undefined };
    } catch (e) {
      setCall({ status: "error", text: (e as Error).message });
      return null;
    }
  }

  async function simulate() {
    const p = prepare();
    if (!p) return;
    setCall({ status: "busy", what: "Simulating…" });
    try {
      const pc = getViemPublicClient(ctx.network);
      const req = { address: ctx.address, abi: ctx.abi, functionName: fn.name, args: p.args, value: p.value, account: ctx.wallet ?? undefined } as never;
      const sim = (await pc.simulateContract(req)) as { result: unknown };
      let gas = "";
      try {
        const g = await pc.estimateContractGas(req);
        const fee = await feeEstimate(pc, g, ctx.symbol);
        gas = `Estimated gas: ${g.toString()}${fee ? ` (${fee})` : ""}`;
      } catch {
        /* the estimate is a bonus */
      }
      setCall({ status: "ok", text: "Simulation succeeded. Nothing was sent.", extra: [fn.outputs.length ? `Would return: ${formatResult(fn.outputs, sim.result)}` : "", gas].filter(Boolean) });
    } catch (e) {
      setCall({ status: "error", text: `Simulation failed. ${friendlyError(e)}` });
    }
  }

  async function send() {
    if (!ctx.wallet) return;
    const p = prepare();
    if (!p) return;
    // Pre-flight: a call that would revert is stopped before the wallet prompt. A second click on the same inputs sends anyway.
    const key = JSON.stringify([fn.signature, values, value]);
    if (warnedKey !== key) {
      setCall({ status: "busy", what: "Checking first…" });
      try {
        await getViemPublicClient(ctx.network).simulateContract({ address: ctx.address, abi: ctx.abi, functionName: fn.name, args: p.args, value: p.value, account: ctx.wallet } as never);
      } catch (e) {
        setWarnedKey(key);
        setCall({ status: "error", text: `Simulation says this would fail: ${friendlyError(e)} Click Send again to send it anyway.` });
        return;
      }
    }
    setWarnedKey(null);
    setCall({ status: "busy", what: "Confirm in your wallet…" });
    try {
      const hash = await getViemWalletClient(ctx.wallet, ctx.network).writeContract({
        address: ctx.address,
        abi: ctx.abi,
        functionName: fn.name,
        args: p.args,
        value: p.value,
      } as never);
      setCall({ status: "busy", what: "Waiting for confirmation…" });
      const receipt = await getViemPublicClient(ctx.network).waitForTransactionReceipt({ hash });
      const events = parseEventLogs({ abi: ctx.abi, logs: receipt.logs }).map((l) => {
        const a = (l as unknown as { args?: unknown }).args;
        const args = a && typeof a === "object" ? Object.entries(a as Record<string, unknown>).map(([k, v]) => `${k}: ${formatValue(v)}`).join(", ") : "";
        return `${(l as unknown as { eventName?: string }).eventName ?? "event"}(${args})`;
      });
      const ok = receipt.status === "success";
      setCall({
        status: ok ? "ok" : "error",
        text: ok ? "Confirmed." : "The transaction was mined but reverted.",
        extra: [`Gas used: ${receipt.gasUsed.toString()}`, `Block: ${receipt.blockNumber.toString()}`, ...events.map((e) => `Event: ${e}`)],
        hash,
      });
    } catch (e) {
      setCall({ status: "error", text: friendlyError(e) });
    }
  }

  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3 py-2.5" data-testid="write-card" data-fn={fn.signature}>
      <div className="flex items-center gap-2">
        <span className="text-[12px] font-mono font-medium text-[var(--text-primary)] truncate">{fn.name}</span>
        <span className={`text-[10px] ${payable ? "text-[var(--accent-warn)]" : "text-[var(--text-tertiary)]"}`}>{fn.stateMutability}</span>
      </div>
      {(fn.inputs.length > 0 || payable) && (
        <div className="mt-2 space-y-1.5">
          <ArgFields fn={fn} values={values} setValues={setValues} disabled={busy} />
          {payable && (
            <div className="flex items-center gap-2">
              <label className="text-[11px] font-mono text-[var(--text-tertiary)] w-28 shrink-0 truncate">value</label>
              <input
                className={input}
                value={value}
                disabled={busy}
                aria-label={`${fn.name} value`}
                placeholder="0   (wei, or write 0.1 ether)"
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
          )}
        </div>
      )}
      <div className="mt-2 flex items-center gap-1.5 flex-wrap">
        <button className={smallBtn} onClick={() => void simulate()} disabled={busy} aria-label={`Simulate ${fn.name}`} title="Runs the call against the chain without sending it and shows the result or the revert reason">
          <FlaskConical size={12} />
          Simulate
        </button>
        <button
          className="flex items-center gap-1.5 text-[11.5px] font-medium px-2.5 py-1.5 rounded-md bg-[var(--accent-link)] text-white hover:opacity-90 disabled:opacity-40 transition-colors"
          onClick={() => void send()}
          disabled={busy || !!ctx.sendBlocked}
          title={ctx.sendBlocked ?? undefined}
          aria-label={`Send ${fn.name}`}
        >
          {busy ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
          {busy ? (call as { what: string }).what : "Send transaction"}
        </button>
      </div>
      {ctx.sendBlocked && <p className="mt-1.5 text-[10.5px] text-[var(--text-tertiary)]">{ctx.sendBlocked}</p>}
      {call.status === "ok" && (
        <div className="mt-2 space-y-0.5" data-testid="write-result">
          <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--accent-signal)]">
            <CheckCircle2 size={12} className="shrink-0" />
            {call.text}
          </div>
          {call.extra?.map((x, i) => (
            <pre key={i} className="text-[11px] font-mono text-[var(--text-secondary)] whitespace-pre-wrap break-all">{x}</pre>
          ))}
          {call.hash && (
            <div className="text-[11px] font-mono text-[var(--text-secondary)] break-all" data-testid="write-hash">
              Tx:{" "}
              {ctx.explorer ? (
                <a href={`${ctx.explorer}/tx/${call.hash}`} target="_blank" rel="noreferrer" className="text-[var(--accent-link)] hover:underline inline-flex items-center gap-1">
                  {call.hash}
                  <ExternalLink size={10} className="shrink-0" />
                </a>
              ) : (
                call.hash
              )}
            </div>
          )}
        </div>
      )}
      {call.status === "error" && (
        <div className="mt-2" data-testid="write-error">
          <p className="text-[11.5px] text-[var(--accent-critical)] whitespace-pre-wrap">{call.text}</p>
          {call.extra?.map((x, i) => (
            <pre key={i} className="text-[11px] font-mono text-[var(--text-secondary)] whitespace-pre-wrap">{x}</pre>
          ))}
        </div>
      )}
    </div>
  );
}

export function InteractPanel() {
  const { address: wallet, chainId, connect, switchNetwork, network, customNetworks } = useWalletStore();
  const net = resolveNetwork(network, customNetworks);
  const onNetwork = chainId === net.chain.id;
  const explorer = explorerUrl(net);
  const compiledAbi = useInteractStore((s) => s.abi);
  const compiledName = useInteractStore((s) => s.abiName);
  const deployedAddress = useInteractStore((s) => s.address);
  const deployedNetwork = useInteractStore((s) => s.addressNetwork);

  const [addr, setAddr] = useState("");
  const [pasteAbi, setPasteAbi] = useState(false);
  const [abiText, setAbiText] = useState("");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmMainnet, setConfirmMainnet] = useState(false);

  const abiChoice = useMemo<{ ok: true; abi: Abi } | { ok: false; error: string }>(() => {
    if (pasteAbi) {
      if (!abiText.trim()) return { ok: false, error: "Paste the contract's ABI." };
      const parsed = parseAbiText(abiText);
      return "abi" in parsed ? { ok: true, abi: parsed.abi } : { ok: false, error: parsed.error };
    }
    return compiledAbi ? { ok: true, abi: compiledAbi } : { ok: false, error: "Nothing compiled yet. Compile on the Deploy tab, or paste an ABI." };
  }, [pasteAbi, abiText, compiledAbi]);

  const fns = useMemo(() => (loaded ? abiFunctions(loaded.abi) : null), [loaded]);
  // The first dozen functions that take no inputs are read automatically when the contract loads.
  const autoReads = useMemo(() => new Set(fns ? fns.reads.filter((f) => f.inputs.length === 0).slice(0, 12).map((f) => f.signature) : []), [fns]);

  async function load() {
    setError(null);
    setLoaded(null);
    const a = addr.trim();
    if (!isAddress(a)) {
      setError("That isn't a valid contract address (0x followed by 40 hex characters).");
      return;
    }
    if (!abiChoice.ok) {
      setError(abiChoice.error);
      return;
    }
    setLoading(true);
    try {
      const code = await getViemPublicClient(network).getCode({ address: a });
      if (!code || code === "0x") {
        setError(`There's no contract at that address on ${net.label}. Check the address and the network.`);
        return;
      }
      setLoaded({ address: a as `0x${string}`, abi: abiChoice.abi, network });
      setConfirmMainnet(false);
    } catch (e) {
      setError(`Couldn't reach ${net.label}: ${friendlyError(e)}`);
    } finally {
      setLoading(false);
    }
  }

  const stale = loaded && loaded.network !== network;
  const sendBlocked = !wallet ? "Connect a wallet to send transactions." : !onNetwork ? `Switch your wallet to ${net.label}.` : net.mainnet && !confirmMainnet ? `Confirm below that this is ${net.label} and uses real ${net.chain.nativeCurrency.symbol}.` : null;
  const ctx: Ctx | null = loaded && !stale ? { ...loaded, wallet, onNetwork, sendBlocked, explorer, symbol: net.chain.nativeCurrency.symbol } : null;

  return (
    <div className="max-w-2xl space-y-4" data-testid="interact-panel">
      <div>
        <div className={label}>Network</div>
        <NetworkPicker onChange={() => { setLoaded(null); setError(null); }} />
      </div>

      <div>
        <div className={label}>Contract address</div>
        <div className="flex items-center gap-2">
          <input className={input} value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="0x…" aria-label="Contract address" spellCheck={false} />
          <button className={smallBtn} onClick={() => void load()} disabled={loading} data-testid="interact-load">
            {loading && <Loader2 size={12} className="animate-spin" />}
            Load contract
          </button>
        </div>
        {deployedAddress && deployedNetwork === network && addr.trim().toLowerCase() !== deployedAddress.toLowerCase() && (
          <button className="mt-1.5 text-[11px] text-[var(--accent-link)] hover:underline font-mono" onClick={() => setAddr(deployedAddress)} data-testid="use-deployed">
            Use the contract you just deployed ({deployedAddress.slice(0, 8)}…{deployedAddress.slice(-4)})
          </button>
        )}
      </div>

      <div>
        <div className={label}>ABI</div>
        {!pasteAbi ? (
          <p className="text-[11.5px] text-[var(--text-secondary)]">
            {compiledAbi ? (
              <>
                Using the last compile: <span className="font-mono text-[var(--text-primary)]">{compiledName}</span> ({compiledAbi.length} entries).{" "}
              </>
            ) : (
              <>No contract compiled yet. </>
            )}
            <button className="text-[var(--accent-link)] hover:underline" onClick={() => setPasteAbi(true)} data-testid="paste-abi">
              Paste a different ABI
            </button>
          </p>
        ) : (
          <div className="space-y-1.5">
            <textarea
              className="w-full h-28 text-[11px] font-mono bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md px-2 py-1.5 text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]"
              value={abiText}
              onChange={(e) => setAbiText(e.target.value)}
              placeholder='[{"type":"function","name":"totalSupply", …}]   or a Hardhat / Foundry artifact'
              aria-label="ABI JSON"
              spellCheck={false}
            />
            <div className="flex items-center gap-3">
              {!abiChoice.ok && abiText.trim() ? <span className="text-[11px] text-[var(--accent-critical)]">{abiChoice.error}</span> : abiChoice.ok ? <span className="text-[11px] text-[var(--accent-signal)]">{abiChoice.abi.length} entries</span> : null}
              <button className="text-[11px] text-[var(--accent-link)] hover:underline ml-auto" onClick={() => setPasteAbi(false)}>
                Use the compiled contract instead
              </button>
            </div>
          </div>
        )}
      </div>

      {!wallet && (
        <div className="flex items-center gap-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 py-3">
          <Wallet size={15} className="text-[var(--text-tertiary)] shrink-0" />
          <p className="text-[12px] text-[var(--text-secondary)] flex-1">Reading works without a wallet. Connect one to send transactions.</p>
          <button onClick={connect} className="text-[11.5px] font-medium px-2.5 py-1.5 rounded-md bg-[var(--accent-avax)] text-white hover:bg-[var(--accent-avax)]/85 transition-colors shrink-0">
            Connect
          </button>
        </div>
      )}
      {wallet && !onNetwork && (
        <div className="flex items-center gap-2.5 rounded-lg border border-[var(--accent-warn)]/40 bg-[var(--accent-warn)]/10 px-3.5 py-3">
          <AlertTriangle size={15} className="text-[var(--accent-warn)] shrink-0" />
          <p className="text-[12px] text-[var(--text-secondary)] flex-1">Your wallet is on a different network. Switch to {net.label} to send transactions.</p>
          <button onClick={() => switchNetwork(network)} className="text-[11.5px] font-medium px-2.5 py-1.5 rounded-md bg-[var(--accent-warn)] text-[var(--bg-void)] hover:opacity-85 transition-colors shrink-0">
            Switch
          </button>
        </div>
      )}

      {error && <p className="text-[11.5px] text-[var(--accent-critical)] whitespace-pre-wrap" data-testid="interact-error">{error}</p>}
      {stale && <p className="text-[11.5px] text-[var(--accent-warn)]">You changed network. Load the contract again to use it on {net.label}.</p>}

      {ctx && fns && (
        <div className="space-y-4" data-testid="interact-loaded">
          <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--accent-signal)]">
            <CheckCircle2 size={12} />
            Contract found on {net.label}
          </div>

          {net.mainnet && (
            <label className="flex items-start gap-2 text-[11.5px] text-[var(--text-secondary)] cursor-pointer leading-snug">
              <input type="checkbox" checked={confirmMainnet} onChange={(e) => setConfirmMainnet(e.target.checked)} className="mt-0.5 accent-[var(--accent-avax)]" />
              I understand transactions here are sent on {net.label}, cost real {net.chain.nativeCurrency.symbol} and can&apos;t be undone.
            </label>
          )}

          <div>
            <div className={label}>Read ({fns.reads.length})</div>
            <div className="space-y-2">
              {fns.reads.length === 0 && <p className="text-[11.5px] text-[var(--text-tertiary)]">This ABI has no view functions.</p>}
              {fns.reads.map((fn) => (
                <ReadCard key={`${ctx.address}:${ctx.network}:${fn.signature}`} fn={fn} ctx={ctx} auto={autoReads.has(fn.signature)} />
              ))}
            </div>
          </div>

          <div>
            <div className={label}>Write ({fns.writes.length})</div>
            <div className="space-y-2">
              {fns.writes.length === 0 && <p className="text-[11.5px] text-[var(--text-tertiary)]">This ABI has no state-changing functions.</p>}
              {fns.writes.map((fn) => (
                <WriteCard key={`${ctx.address}:${ctx.network}:${fn.signature}`} fn={fn} ctx={ctx} />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
