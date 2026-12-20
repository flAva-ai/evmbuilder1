"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, ExternalLink, Loader2, Plus, Search, Trash2, XCircle } from "lucide-react";
import type { AnchorResult } from "@/lib/solana/anchor-compiler";
import { fetchAccount, fetchProgramAccounts, fetchSolanaConfig, fetchTransaction, formatSol, type AccountLookup, type Cluster, type ProgramAccountsResult } from "@/lib/solana-api";
import { base64ToBytes, decodeAccountData, hexOf, parseIdl, type Decoded, type LooseIdl } from "@/lib/solana/idl-decode";
import { KNOWN_PROGRAMS, decodeSolanaTx, type DecodedSolIx, type DecodedSolTx, type IdlSource } from "@/lib/solana/tx-decode";
import { MAX_SEEDS, SEED_TYPES, derivePda, type DerivedPda, type Seed } from "@/lib/solana/pda";

type Sub = "account" | "tx" | "pda";

const input =
  "flex-1 min-w-0 text-[11.5px] font-mono bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md px-2 py-1.5 text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]";
const label = "text-[10px] uppercase tracking-wide text-[var(--text-tertiary)] mb-1.5";
const btn =
  "flex items-center gap-1.5 text-[11.5px] font-medium px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors";

const explorer = (kind: "tx" | "address", id: string, cluster: Cluster) => `https://explorer.solana.com/${kind}/${id}${cluster === "mainnet" ? "" : `?cluster=${cluster}`}`;

function Row({ k, children, testid }: { k: string; children: React.ReactNode; testid?: string }) {
  return (
    <div className="flex gap-3 text-[11.5px] py-1 border-t border-[var(--border-hairline)] first:border-t-0" data-testid={testid}>
      <span className="w-28 shrink-0 text-[var(--text-tertiary)]">{k}</span>
      <span className="min-w-0 break-all font-mono text-[var(--text-primary)]">{children}</span>
    </div>
  );
}

const Box = ({ children, testid }: { children: React.ReactNode; testid?: string }) => (
  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 py-2" data-testid={testid}>
    {children}
  </div>
);

function Json({ value, testid }: { value: unknown; testid?: string }) {
  return (
    <pre className="text-[11px] font-mono text-[var(--text-secondary)] bg-[var(--bg-void)] border border-[var(--border-hairline)] rounded px-2.5 py-2 overflow-x-auto thin-scroll max-h-72" data-testid={testid}>
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

const short = (a: string) => (a.length > 16 ? `${a.slice(0, 6)}…${a.slice(-6)}` : a);
const nameOf = (id: string, idls: IdlSource[]) => KNOWN_PROGRAMS[id] ?? idls.find((s) => s.idl.address === id)?.idl.metadata?.name;

/* ------------------------------ shared controls ------------------------------ */

function ClusterPick({ cluster, setCluster, mainnet }: { cluster: Cluster; setCluster: (c: Cluster) => void; mainnet: boolean }) {
  return (
    <div className="inline-flex rounded-md border border-[var(--border-hairline)] overflow-hidden" role="group" aria-label="Network">
      {(["devnet", "testnet", "mainnet"] as Cluster[]).map((c) => (
        <button
          key={c}
          onClick={() => setCluster(c)}
          disabled={c === "mainnet" && !mainnet}
          aria-pressed={cluster === c}
          title={c === "mainnet" && !mainnet ? "Mainnet needs Helius, which isn't available right now." : undefined}
          className={`text-[11.5px] px-3 py-1.5 transition-colors disabled:opacity-40 ${cluster === c ? "bg-[var(--bg-raised)] text-[var(--text-primary)]" : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"}`}
        >
          {c}
        </button>
      ))}
    </div>
  );
}

function IdlBox({ pasted, setPasted, error, hasOwn }: { pasted: string; setPasted: (v: string) => void; error: string | null; hasOwn: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <p className="text-[11px] text-[var(--text-tertiary)] leading-snug">
        {hasOwn ? "Your program's IDL is used automatically. " : "Compile a program on the canvas to use its IDL automatically. "}
        <button className="text-[var(--accent-link)] hover:underline" onClick={() => setOpen((v) => !v)} data-testid="idl-toggle">
          {open ? "Hide" : "Add"} another IDL
        </button>{" "}
        to name another Anchor program&apos;s accounts and instructions.
      </p>
      {open && (
        <div className="mt-1.5">
          <textarea
            className="w-full h-24 text-[11px] font-mono bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md px-2 py-1.5 text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder="Paste an Anchor IDL (target/idl/<name>.json)"
            aria-label="IDL JSON"
            spellCheck={false}
          />
          {pasted.trim() && (error ? <p className="text-[11px] text-[var(--accent-critical)]">{error}</p> : <p className="text-[11px] text-[var(--accent-signal)]">IDL accepted</p>)}
        </div>
      )}
    </div>
  );
}

/* ------------------------------ account ------------------------------ */

function hexDump(bytes: Uint8Array, max = 256): string {
  const lines: string[] = [];
  for (let i = 0; i < Math.min(bytes.length, max); i += 16) {
    const chunk = bytes.slice(i, i + 16);
    const hex = Array.from(chunk, (b) => b.toString(16).padStart(2, "0")).join(" ").padEnd(47);
    const txt = Array.from(chunk, (b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : ".")).join("");
    lines.push(`${i.toString(16).padStart(4, "0")}  ${hex}  ${txt}`);
  }
  if (bytes.length > max) lines.push(`… ${bytes.length - max} more bytes`);
  return lines.join("\n");
}

function tryDecode(sources: IdlSource[], bytes: Uint8Array): { name: string; value: Decoded; trailing: number; source: string } | { error: string } | null {
  for (const s of sources) {
    try {
      const d = decodeAccountData(s.idl, bytes);
      if (d) return { name: d.name, value: d.value, trailing: d.trailingBytes, source: s.label };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Couldn't read the account." };
    }
  }
  return null;
}

function AccountTab({ cluster, sources, defaultProgram }: { cluster: Cluster; sources: IdlSource[]; defaultProgram: string }) {
  const [address, setAddress] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acct, setAcct] = useState<AccountLookup | null>(null);

  // program accounts
  const accountTypes = useMemo(() => sources.flatMap((s) => (s.idl.accounts ?? []).map((a) => ({ source: s, name: a.name, disc: a.discriminator }))), [sources]);
  const [typeIdx, setTypeIdx] = useState(0);
  const [programId, setProgramId] = useState(defaultProgram);
  const [listing, setListing] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [list, setList] = useState<(ProgramAccountsResult & { typeName: string; source: IdlSource }) | null>(null);

  async function lookup(addr = address) {
    setError(null);
    setAcct(null);
    setLoading(true);
    try {
      setAcct(await fetchAccount(cluster, addr));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lookup failed.");
    } finally {
      setLoading(false);
    }
  }

  async function listAccounts() {
    const t = accountTypes[typeIdx];
    if (!t?.disc) return;
    setListError(null);
    setList(null);
    setListing(true);
    try {
      const r = await fetchProgramAccounts(cluster, programId, hexOf(t.disc), 25);
      setList({ ...r, typeName: t.name, source: t.source });
    } catch (e) {
      setListError(e instanceof Error ? e.message : "Lookup failed.");
    } finally {
      setListing(false);
    }
  }

  const decoded = useMemo(() => {
    if (!acct?.dataBase64) return null;
    const bytes = base64ToBytes(acct.dataBase64);
    return { bytes, result: tryDecode(sources, bytes) };
  }, [acct, sources]);

  return (
    <div className="space-y-5" data-testid="inspect-account">
      <div>
        <div className={label}>Account address</div>
        <div className="flex items-center gap-2">
          <input className={input} value={address} onChange={(e) => setAddress(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !loading && void lookup()} placeholder="A wallet, token account, mint, program or PDA" aria-label="Account address" spellCheck={false} />
          <button className={btn} onClick={() => void lookup()} disabled={loading || !address.trim()} data-testid="account-lookup">
            {loading ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
            Look up
          </button>
        </div>
      </div>
      {error && <p className="text-[11.5px] text-[var(--accent-critical)]" data-testid="inspect-error">{error}</p>}

      {acct && !acct.exists && (
        <p className="text-[12px] text-[var(--text-secondary)]" data-testid="account-missing">
          Nothing exists at this address on {cluster}. It has never been funded, or it was closed. Check the network too.
        </p>
      )}

      {acct?.exists && (
        <div className="space-y-4" data-testid="account-result">
          <Box>
            <Row k="Address">{acct.address}</Row>
            <Row k="Balance" testid="account-balance">{formatSol(acct.lamports)} SOL <span className="text-[var(--text-tertiary)]">({acct.lamports.toLocaleString()} lamports)</span></Row>
            <Row k="Owner">
              {acct.owner}
              {acct.owner && nameOf(acct.owner, sources) && <span className="text-[var(--text-tertiary)]"> · {nameOf(acct.owner, sources)}</span>}
            </Row>
            <Row k="Size">{acct.space.toLocaleString()} bytes</Row>
            <Row k="Executable">{acct.executable ? "yes (a program)" : "no"}</Row>
            {acct.rentExemptMin != null && acct.space > 0 && (
              <Row k="Rent-exempt min">
                {formatSol(acct.rentExemptMin)} SOL
                {acct.lamports < acct.rentExemptMin && <span className="text-[var(--accent-warn)]"> · this account holds less than that</span>}
              </Row>
            )}
          </Box>
          <a href={explorer("address", acct.address, cluster)} target="_blank" rel="noreferrer" className="text-[11px] text-[var(--accent-link)] hover:underline inline-flex items-center gap-1">
            View on explorer <ExternalLink size={10} />
          </a>

          {acct.parsed && (
            <div>
              <div className={label}>Contents · {acct.parsed.program}{acct.parsed.type ? ` · ${acct.parsed.type}` : ""}</div>
              <Json value={acct.parsed.info} testid="account-parsed" />
            </div>
          )}

          {decoded && (
            <div>
              {decoded.result && "name" in decoded.result ? (
                <>
                  <div className={label}>Decoded as {decoded.result.name} · from {decoded.result.source}</div>
                  <Json value={decoded.result.value} testid="account-decoded" />
                  {decoded.result.trailing > 0 && (
                    <p className="mt-1 text-[11px] text-[var(--accent-warn)]">{decoded.result.trailing} bytes are left over after the fields. The IDL may be for a different version of this program.</p>
                  )}
                </>
              ) : decoded.result && "error" in decoded.result ? (
                <p className="text-[11.5px] text-[var(--accent-warn)]" data-testid="account-decode-error">The IDL recognises this account type but couldn&apos;t read it: {decoded.result.error}</p>
              ) : (
                <p className="text-[11.5px] text-[var(--text-secondary)]">
                  No IDL here describes this account{acct.owner ? ` (owner ${short(acct.owner)})` : ""}. Add the program&apos;s IDL above to decode it.
                </p>
              )}
              <div className={`${label} mt-3`}>Raw data{acct.truncated ? " (first 64 KB)" : ""}</div>
              <pre className="text-[10.5px] font-mono text-[var(--text-tertiary)] bg-[var(--bg-void)] border border-[var(--border-hairline)] rounded px-2.5 py-2 overflow-x-auto thin-scroll max-h-56" data-testid="account-hex">{hexDump(decoded.bytes)}</pre>
            </div>
          )}
        </div>
      )}

      {accountTypes.length > 0 && (
        <div className="border-t border-[var(--border-hairline)] pt-4" data-testid="program-accounts">
          <div className={label}>All accounts of one type</div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={typeIdx}
              onChange={(e) => setTypeIdx(Number(e.target.value))}
              aria-label="Account type"
              className="text-[11.5px] bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md px-2 py-1.5 text-[var(--text-primary)]"
            >
              {accountTypes.map((t, i) => (
                <option key={`${t.source.label}:${t.name}`} value={i}>{t.name}</option>
              ))}
            </select>
            <input className={input} value={programId} onChange={(e) => setProgramId(e.target.value)} placeholder="Program address" aria-label="Program address" spellCheck={false} />
            <button className={btn} onClick={() => void listAccounts()} disabled={listing || !programId.trim()} data-testid="list-accounts">
              {listing && <Loader2 size={12} className="animate-spin" />}
              List accounts
            </button>
          </div>
          {listError && <p className="mt-2 text-[11.5px] text-[var(--accent-critical)]" data-testid="list-error">{listError}</p>}
          {list && (
            <div className="mt-3 space-y-2" data-testid="list-result">
              <p className="text-[11.5px] text-[var(--text-secondary)]">
                {list.total === 0 ? `No ${list.typeName} accounts exist for this program on ${cluster}.` : `${list.total} ${list.typeName} account${list.total === 1 ? "" : "s"}${list.total > list.accounts.length ? `, showing the first ${list.accounts.length}` : ""}.`}
              </p>
              {list.accounts.map((a) => {
                let value: unknown;
                try {
                  value = decodeAccountData(list.source.idl, base64ToBytes(a.dataBase64))?.value;
                } catch (e) {
                  value = { error: e instanceof Error ? e.message : "unreadable" };
                }
                return (
                  <details key={a.pubkey} className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3 py-2" data-testid="list-item">
                    <summary className="cursor-pointer text-[11.5px] font-mono text-[var(--text-primary)] break-all">{a.pubkey}</summary>
                    <div className="mt-2 space-y-1.5">
                      <Json value={value} />
                      <button className="text-[11px] text-[var(--accent-link)] hover:underline" onClick={() => { setAddress(a.pubkey); void lookup(a.pubkey); window.scrollTo?.({ top: 0 }); }}>
                        Open this account
                      </button>
                    </div>
                  </details>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------ transaction ------------------------------ */

function IxView({ ix, idls, depth = 0 }: { ix: DecodedSolIx; idls: IdlSource[]; depth?: number }) {
  const [open, setOpen] = useState(depth === 0 && ix.kind !== "raw");
  return (
    <div className={depth ? "ml-4 border-l border-[var(--border-hairline)] pl-3" : ""} data-testid="tx-ix" data-kind={ix.kind}>
      <button className="w-full flex items-start gap-1.5 text-left py-1" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? <ChevronDown size={12} className="mt-1 shrink-0 text-[var(--text-tertiary)]" /> : <ChevronRight size={12} className="mt-1 shrink-0 text-[var(--text-tertiary)]" />}
        <span className="min-w-0">
          <span className="text-[11px] text-[var(--text-tertiary)] mr-1.5">#{ix.index}</span>
          <span className={`text-[12px] font-mono ${ix.kind === "raw" ? "text-[var(--text-secondary)]" : "text-[var(--text-primary)] font-medium"}`}>{ix.title}</span>
          <span className="block text-[10.5px] text-[var(--text-tertiary)] font-mono break-all">
            {ix.programName === "Unknown program" ? short(ix.programId) : ix.programName}
            {ix.source ? ` · named from ${ix.source}` : ""}
          </span>
        </span>
      </button>
      {open && (
        <div className="pb-2 space-y-2">
          {ix.args.length > 0 && <Json value={Object.fromEntries(ix.args.map((a) => [a.name, a.value]))} />}
          {ix.accounts.length > 0 && (
            <div className="text-[11px] font-mono space-y-0.5">
              {ix.accounts.map((a, i) => (
                <div key={i} className="flex gap-2 break-all">
                  <span className="w-28 shrink-0 text-[var(--text-tertiary)] truncate">{a.name ?? `account ${i + 1}`}</span>
                  <span className="text-[var(--text-secondary)]">
                    {a.pubkey}
                    {a.signer && <span className="text-[var(--accent-signal)]"> signer</span>}
                    {a.writable && <span className="text-[var(--accent-warn)]"> writable</span>}
                  </span>
                </div>
              ))}
            </div>
          )}
          {ix.kind === "raw" && ix.dataHex && (
            <p className="text-[10.5px] font-mono text-[var(--text-tertiary)] break-all">data 0x{ix.dataHex.slice(0, 160)}{ix.dataHex.length > 160 ? "…" : ""}</p>
          )}
        </div>
      )}
      {ix.inner.map((c) => (
        <IxView key={c.index} ix={c} idls={idls} depth={depth + 1} />
      ))}
    </div>
  );
}

function TxTab({ cluster, sources }: { cluster: Cluster; sources: IdlSource[] }) {
  const [sig, setSig] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fetched, setFetched] = useState<{ raw: Awaited<ReturnType<typeof fetchTransaction>>["tx"]; signature: string; cluster: Cluster } | null>(null);
  const [showLogs, setShowLogs] = useState(false);

  async function decode() {
    setError(null);
    setFetched(null);
    setLoading(true);
    try {
      const r = await fetchTransaction(cluster, sig);
      setFetched({ raw: r.tx, signature: r.signature, cluster });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lookup failed.");
    } finally {
      setLoading(false);
    }
  }

  // Decoding is local, so adding an IDL re-reads the same transaction without another request.
  const tx: DecodedSolTx | null = useMemo(() => (fetched ? decodeSolanaTx(fetched.raw, fetched.signature, sources) : null), [fetched, sources]);

  return (
    <div className="space-y-4" data-testid="inspect-tx">
      <div>
        <div className={label}>Transaction signature</div>
        <div className="flex items-center gap-2">
          <input className={input} value={sig} onChange={(e) => setSig(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !loading && void decode()} placeholder="The signature from a wallet or explorer" aria-label="Transaction signature" spellCheck={false} />
          <button className={btn} onClick={() => void decode()} disabled={loading || !sig.trim()} data-testid="tx-lookup">
            {loading ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
            Decode
          </button>
        </div>
      </div>
      {error && <p className="text-[11.5px] text-[var(--accent-critical)]" data-testid="inspect-error">{error}</p>}

      {tx && fetched && (
        <div className="space-y-4" data-testid="sol-tx-result">
          <div className="flex items-center gap-2">
            {tx.status === "success" ? (
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--accent-signal)]" data-testid="sol-tx-status"><CheckCircle2 size={14} /> Success</span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--accent-critical)]" data-testid="sol-tx-status"><XCircle size={14} /> Failed</span>
            )}
            <a href={explorer("tx", tx.signature, fetched.cluster)} target="_blank" rel="noreferrer" className="text-[11px] text-[var(--accent-link)] hover:underline inline-flex items-center gap-1 ml-auto">
              View on explorer <ExternalLink size={10} />
            </a>
          </div>
          {tx.error && <p className="text-[12px] text-[var(--accent-critical)]" data-testid="sol-tx-error">{tx.error.text}</p>}

          <Box>
            <Row k="Fee">{formatSol(tx.feeLamports)} SOL <span className="text-[var(--text-tertiary)]">({tx.feeLamports.toLocaleString()} lamports)</span></Row>
            {tx.computeUnits != null && <Row k="Compute units">{tx.computeUnits.toLocaleString()}</Row>}
            <Row k="Slot">{tx.slot?.toLocaleString() ?? "—"}{tx.blockTime ? ` · ${new Date(tx.blockTime * 1000).toISOString().replace("T", " ").slice(0, 19)} UTC` : ""}</Row>
            <Row k="Version">{tx.version}</Row>
            <Row k="Signers">{tx.signers.join(", ")}</Row>
          </Box>

          <div>
            <div className={label}>Instructions ({tx.instructions.length})</div>
            <Box>
              {tx.instructions.map((ix) => (
                <IxView key={ix.index} ix={ix} idls={sources} />
              ))}
            </Box>
          </div>

          {tx.solChanges.length > 0 && (
            <div>
              <div className={label}>SOL balance changes</div>
              <Box testid="sol-changes">
                {tx.solChanges.map((c) => (
                  <Row key={c.account} k={nameOf(c.account, sources) ?? short(c.account)}>
                    <span className={c.change < 0 ? "text-[var(--accent-critical)]" : "text-[var(--accent-signal)]"}>{c.change > 0 ? "+" : "-"}{formatSol(Math.abs(c.change))}</span>
                    <span className="text-[var(--text-tertiary)]"> → {formatSol(c.after)} SOL</span>
                  </Row>
                ))}
              </Box>
            </div>
          )}

          {tx.tokenChanges.length > 0 && (
            <div>
              <div className={label}>Token balance changes</div>
              <Box testid="token-changes">
                {tx.tokenChanges.map((c, i) => (
                  <Row key={i} k={short(c.owner ?? c.account)}>
                    <span className={c.change.startsWith("-") ? "text-[var(--accent-critical)]" : "text-[var(--accent-signal)]"}>{c.change}</span>
                    <span className="text-[var(--text-tertiary)]"> of {short(c.mint)}</span>
                  </Row>
                ))}
              </Box>
            </div>
          )}

          {tx.events.length > 0 && (
            <div>
              <div className={label}>Events</div>
              <div className="space-y-2" data-testid="sol-events">
                {tx.events.map((e, i) => (
                  <Box key={i}>
                    <div className="text-[12px] font-mono text-[var(--text-primary)]">{e.name}</div>
                    <div className="text-[10.5px] text-[var(--text-tertiary)] mb-1">decoded with {e.source}</div>
                    <Json value={e.value} />
                  </Box>
                ))}
              </div>
            </div>
          )}

          <div>
            <button className="flex items-center gap-1.5 text-[11px] text-[var(--accent-link)] hover:underline" onClick={() => setShowLogs((v) => !v)} data-testid="logs-toggle">
              {showLogs ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              Program logs ({tx.logs.length})
            </button>
            {showLogs && (
              <pre className="mt-1.5 text-[10.5px] font-mono bg-[var(--bg-void)] border border-[var(--border-hairline)] rounded px-2.5 py-2 overflow-x-auto thin-scroll max-h-72" data-testid="sol-logs">
                {tx.logs.map((l, i) => (
                  <div
                    key={i}
                    style={{ paddingLeft: l.depth * 14 }}
                    className={l.kind === "fail" ? "text-[var(--accent-critical)]" : l.kind === "log" ? "text-[var(--text-primary)]" : "text-[var(--text-tertiary)]"}
                  >
                    {l.text.replace(/^Program (\S+)/, (_, id: string) => `Program ${nameOf(id, sources) ?? short(id)}`)}
                  </div>
                ))}
              </pre>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------ PDA ------------------------------ */

function PdaTab({ defaultProgram }: { defaultProgram: string }) {
  const [programId, setProgramId] = useState(defaultProgram);
  const [seeds, setSeeds] = useState<Seed[]>([{ type: "string", value: "" }]);
  const [out, setOut] = useState<{ ok: true; pda: DerivedPda } | { ok: false; error: string } | null>(null);

  function derive() {
    try {
      setOut({ ok: true, pda: derivePda(programId, seeds) });
    } catch (e) {
      setOut({ ok: false, error: e instanceof Error ? e.message : "Couldn't derive that address." });
    }
  }
  const setSeed = (i: number, patch: Partial<Seed>) => {
    setSeeds((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
    setOut(null);
  };

  return (
    <div className="space-y-4" data-testid="inspect-pda">
      <div>
        <div className={label}>Program address</div>
        <input className={`${input} w-full`} value={programId} onChange={(e) => { setProgramId(e.target.value); setOut(null); }} placeholder="The program that owns the PDA" aria-label="PDA program address" spellCheck={false} />
      </div>
      <div>
        <div className={label}>Seeds, in order</div>
        <div className="space-y-1.5">
          {seeds.map((s, i) => (
            <div key={i} className="flex items-center gap-2">
              <select
                value={s.type}
                onChange={(e) => setSeed(i, { type: e.target.value as Seed["type"] })}
                aria-label={`Seed ${i + 1} type`}
                className="text-[11.5px] bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md px-2 py-1.5 text-[var(--text-primary)] w-28 shrink-0"
              >
                {SEED_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
              <input className={input} value={s.value} onChange={(e) => setSeed(i, { value: e.target.value })} placeholder={SEED_TYPES.find((t) => t.value === s.type)?.hint} aria-label={`Seed ${i + 1} value`} spellCheck={false} />
              <button className="p-1.5 text-[var(--text-tertiary)] hover:text-[var(--accent-critical)] disabled:opacity-30" onClick={() => { setSeeds((x) => x.filter((_, j) => j !== i)); setOut(null); }} disabled={seeds.length === 1} aria-label={`Remove seed ${i + 1}`}>
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <button className={btn} onClick={() => { setSeeds((s) => [...s, { type: "pubkey", value: "" }]); setOut(null); }} disabled={seeds.length >= MAX_SEEDS}>
            <Plus size={12} /> Add seed
          </button>
          <button className={btn} onClick={derive} data-testid="pda-derive">Derive address</button>
        </div>
      </div>
      {out && !out.ok && <p className="text-[11.5px] text-[var(--accent-critical)]" data-testid="pda-error">{out.error}</p>}
      {out?.ok && (
        <Box testid="pda-result">
          <Row k="PDA" testid="pda-address">{out.pda.address}</Row>
          <Row k="Bump">{out.pda.bump}</Row>
          <Row k="Seed bytes">{out.pda.seedBytes.join(", ") || "none"}</Row>
        </Box>
      )}
      <p className="text-[11px] text-[var(--text-tertiary)] leading-snug">
        Works out the address on your device; nothing is sent anywhere. A program-derived address has no private key, so only the program can sign for it.
      </p>
    </div>
  );
}

/* ------------------------------ panel ------------------------------ */

export function SolanaInspect({ result }: { result: AnchorResult }) {
  const [sub, setSub] = useState<Sub>("account");
  const [cluster, setCluster] = useState<Cluster>("devnet");
  const [mainnet, setMainnet] = useState(false);
  const [pasted, setPasted] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetchSolanaConfig()
      .then((c) => {
        if (cancelled) return;
        setMainnet(c.mainnet.enabled);
        setCluster((cur) => (cur === "devnet" ? c.defaultNetwork === "mainnet" && !c.mainnet.enabled ? "devnet" : cur : cur));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const own: IdlSource | null = useMemo(() => {
    if (!result.idl) return null;
    const parsed = parseIdl(result.idl);
    if (!("idl" in parsed)) return null;
    return { idl: { ...parsed.idl, address: parsed.idl.address ?? result.programId }, label: "your program" };
  }, [result.idl, result.programId]);

  const extra = useMemo<{ source: IdlSource | null; error: string | null }>(() => {
    if (!pasted.trim()) return { source: null, error: null };
    const parsed = parseIdl(pasted);
    return "idl" in parsed ? { source: { idl: parsed.idl as LooseIdl, label: "the IDL you pasted" }, error: null } : { source: null, error: parsed.error };
  }, [pasted]);

  const sources = useMemo(() => [...(own ? [own] : []), ...(extra.source ? [extra.source] : [])], [own, extra.source]);

  const tabBtn = (v: Sub, text: string) => (
    <button
      key={v}
      onClick={() => setSub(v)}
      aria-pressed={sub === v}
      data-testid={`inspect-tab-${v}`}
      className={`text-[11.5px] font-medium px-3 py-1.5 rounded-md transition-colors ${sub === v ? "bg-[var(--bg-raised)] text-[var(--text-primary)]" : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"}`}
    >
      {text}
    </button>
  );

  return (
    <div className="h-full overflow-y-auto thin-scroll" data-testid="solana-inspect">
      <div className="p-4 sm:p-6 max-w-3xl space-y-4">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1">
            {tabBtn("account", "Account")}
            {tabBtn("tx", "Transaction")}
            {tabBtn("pda", "PDA")}
          </div>
          <div className="ml-auto">
            <ClusterPick cluster={cluster} setCluster={setCluster} mainnet={mainnet} />
          </div>
        </div>
        {cluster === "mainnet" && (
          <p className="flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
            <AlertTriangle size={12} /> Mainnet lookups are read-only.
          </p>
        )}
        {sub !== "pda" && <IdlBox pasted={pasted} setPasted={setPasted} error={extra.error} hasOwn={!!own} />}
        {sub === "account" && <AccountTab cluster={cluster} sources={sources} defaultProgram={result.programId ?? ""} />}
        {sub === "tx" && <TxTab cluster={cluster} sources={sources} />}
        {sub === "pda" && <PdaTab defaultProgram={result.programId ?? ""} />}
      </div>
    </div>
  );
}
