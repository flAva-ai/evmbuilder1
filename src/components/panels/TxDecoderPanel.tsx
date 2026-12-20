"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, ExternalLink, Loader2, Search, XCircle } from "lucide-react";
import type { Abi } from "viem";
import { explorerUrl, getViemPublicClient, resolveNetwork, useWalletStore } from "@/lib/wallet-store";
import { decodeEvmTx, type DecodedTx } from "@/lib/evm/decode-tx";
import { parseAbiText, friendlyError } from "@/lib/evm/interact";
import { useInteractStore } from "@/lib/evm/interact-store";
import { NetworkPicker } from "./NetworkPicker";

const input =
  "flex-1 min-w-0 text-[11.5px] font-mono bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md px-2 py-1 text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]";
const label = "text-[10px] uppercase tracking-wide text-[var(--text-tertiary)] mb-1.5";

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 text-[11.5px] py-1 border-t border-[var(--border-hairline)] first:border-t-0">
      <span className="w-24 shrink-0 text-[var(--text-tertiary)]">{k}</span>
      <span className="min-w-0 break-all font-mono text-[var(--text-primary)]">{children}</span>
    </div>
  );
}

export function TxDecoderPanel() {
  const { network, customNetworks } = useWalletStore();
  const net = resolveNetwork(network, customNetworks);
  const explorer = explorerUrl(net);
  const compiledAbi = useInteractStore((s) => s.abi);
  const compiledName = useInteractStore((s) => s.abiName);

  const [hash, setHash] = useState("");
  const [abiText, setAbiText] = useState("");
  const [showAbi, setShowAbi] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tx, setTx] = useState<(DecodedTx & { networkLabel: string }) | null>(null);

  const pasted = useMemo(() => (abiText.trim() ? parseAbiText(abiText) : null), [abiText]);

  async function decode() {
    setError(null);
    setTx(null);
    const abis: { name: string; abi: Abi }[] = [];
    if (pasted) {
      if ("error" in pasted) {
        setError(`The ABI you pasted can't be used: ${pasted.error}`);
        return;
      }
      abis.push({ name: "your pasted ABI", abi: pasted.abi });
    }
    if (compiledAbi) abis.push({ name: compiledName || "your compiled contract", abi: compiledAbi });
    setLoading(true);
    try {
      const out = await decodeEvmTx(getViemPublicClient(network) as never, hash.trim(), net.chain.nativeCurrency.symbol, net.chain.nativeCurrency.decimals, abis);
      setTx({ ...out, networkLabel: net.label });
    } catch (e) {
      setError(e instanceof Error && !("shortMessage" in e) ? e.message : friendlyError(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-4" data-testid="tx-panel">
      <div>
        <div className={label}>Network</div>
        <NetworkPicker onChange={() => { setTx(null); setError(null); }} />
      </div>

      <div>
        <div className={label}>Transaction hash</div>
        <div className="flex items-center gap-2">
          <input
            className={input}
            value={hash}
            onChange={(e) => setHash(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !loading && void decode()}
            placeholder="0x…"
            aria-label="Transaction hash"
            spellCheck={false}
          />
          <button
            onClick={() => void decode()}
            disabled={loading || !hash.trim()}
            data-testid="tx-decode"
            className="flex items-center gap-1.5 text-[11.5px] font-medium px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors"
          >
            {loading ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
            Decode
          </button>
        </div>
        <p className="mt-1.5 text-[11px] text-[var(--text-tertiary)] leading-snug">
          Decodes the call and events of any transaction on {net.label}. Standard token calls (ERC-20, ERC-721, ERC-1155) decode on their own
          {compiledAbi ? `, and so do calls to ${compiledName || "your compiled contract"}` : ""}.{" "}
          <button className="text-[var(--accent-link)] hover:underline" onClick={() => setShowAbi((v) => !v)} data-testid="tx-abi-toggle">
            {showAbi ? "Hide" : "Add"} another ABI
          </button>
        </p>
        {showAbi && (
          <div className="mt-1.5">
            <textarea
              className="w-full h-24 text-[11px] font-mono bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md px-2 py-1.5 text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]"
              value={abiText}
              onChange={(e) => setAbiText(e.target.value)}
              placeholder="Paste an ABI array or a build artifact"
              aria-label="Extra ABI JSON"
              spellCheck={false}
            />
            {pasted && "error" in pasted && <p className="text-[11px] text-[var(--accent-critical)]">{pasted.error}</p>}
            {pasted && "abi" in pasted && <p className="text-[11px] text-[var(--accent-signal)]">{pasted.abi.length} entries</p>}
          </div>
        )}
      </div>

      {error && <p className="text-[11.5px] text-[var(--accent-critical)] whitespace-pre-wrap" data-testid="tx-error">{error}</p>}

      {tx && (
        <div className="space-y-4" data-testid="tx-result">
          <div className="flex items-center gap-2">
            {tx.status === "success" ? (
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--accent-signal)]" data-testid="tx-status"><CheckCircle2 size={14} /> Success</span>
            ) : tx.status === "reverted" ? (
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--accent-critical)]" data-testid="tx-status"><XCircle size={14} /> Reverted</span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--accent-warn)]" data-testid="tx-status"><Loader2 size={14} className="animate-spin" /> Pending</span>
            )}
            {explorer && (
              <a href={`${explorer}/tx/${tx.hash}`} target="_blank" rel="noreferrer" className="text-[11px] text-[var(--accent-link)] hover:underline inline-flex items-center gap-1 ml-auto">
                View on explorer <ExternalLink size={10} />
              </a>
            )}
          </div>

          {tx.revert && <p className="text-[12px] text-[var(--accent-critical)]" data-testid="tx-revert">{tx.revert}</p>}

          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 py-2">
            <Row k="From">{tx.from}</Row>
            {tx.to ? <Row k="To">{tx.to}</Row> : <Row k="Created">{tx.contractCreated ?? "(contract creation)"}</Row>}
            <Row k="Value">{tx.value} {tx.symbol}</Row>
            {tx.fee && <Row k="Fee">{tx.fee} {tx.symbol}{tx.gasPriceGwei ? ` (${Number(tx.gasPriceGwei).toLocaleString(undefined, { maximumFractionDigits: 4 })} gwei)` : ""}</Row>}
            <Row k="Gas">{tx.gasUsed ?? "—"} used of {tx.gasLimit}</Row>
            <Row k="Block">{tx.blockNumber ?? "pending"}{tx.timestamp ? ` · ${new Date(tx.timestamp * 1000).toISOString().replace("T", " ").slice(0, 19)} UTC` : ""}</Row>
            <Row k="Nonce">{tx.nonce}</Row>
          </div>

          <div>
            <div className={label}>Call</div>
            {tx.call ? (
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 py-2.5" data-testid="tx-call">
                <div className="text-[12px] font-mono text-[var(--text-primary)]" data-testid="tx-call-name">{tx.call.signature}</div>
                <div className="text-[10.5px] text-[var(--text-tertiary)] mb-1">decoded with {tx.call.source}</div>
                {tx.call.args.map((a, i) => (
                  <Row key={i} k={a.name}><span className="text-[var(--text-tertiary)]">{a.type} </span>{a.value}</Row>
                ))}
              </div>
            ) : !tx.to ? (
              <p className="text-[11.5px] text-[var(--text-secondary)]" data-testid="tx-creation">Contract creation with {tx.inputBytes.toLocaleString()} bytes of code and constructor arguments.</p>
            ) : tx.selector ? (
              <p className="text-[11.5px] text-[var(--text-secondary)]" data-testid="tx-call-unknown">
                Function selector <span className="font-mono text-[var(--text-primary)]">{tx.selector}</span> with {tx.inputBytes - 4} bytes of arguments. It isn&apos;t in a standard interface or the ABIs you have, so add the contract&apos;s ABI above to decode it.
              </p>
            ) : (
              <p className="text-[11.5px] text-[var(--text-secondary)]">A plain transfer of value: no call data.</p>
            )}
          </div>

          <div>
            <div className={label}>Events ({tx.events.length})</div>
            {tx.events.length === 0 && <p className="text-[11.5px] text-[var(--text-tertiary)]">No events were emitted.</p>}
            <div className="space-y-2">
              {tx.events.map((ev) => (
                <div key={ev.index} className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 py-2" data-testid="tx-event">
                  <div className="text-[12px] font-mono text-[var(--text-primary)]">{ev.name ?? "Unknown event"}</div>
                  <div className="text-[10.5px] text-[var(--text-tertiary)] font-mono break-all mb-1">
                    from {ev.address}
                    {ev.source ? ` · decoded with ${ev.source}` : ev.topic0 ? ` · topic ${ev.topic0.slice(0, 10)}…` : ""}
                  </div>
                  {ev.args.map((a, i) => (
                    <Row key={i} k={a.name}><span className="text-[var(--text-tertiary)]">{a.type} </span>{a.value}</Row>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
