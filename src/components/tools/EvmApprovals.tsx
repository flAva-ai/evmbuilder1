"use client";

import { useMemo, useState } from "react";
import { ShieldAlert } from "lucide-react";
import type { Address, Hex } from "viem";
import { APPROVAL_ABI, describeAllowance, parsePairs, type AllowanceLevel, type Pair } from "@/lib/evm/approvals";
import { revertReasonFrom } from "@/lib/evm/simulate";
import { explorerUrl, getViemPublicClient, getViemWalletClient, resolveNetwork, useWalletStore } from "@/lib/wallet-store";
import { Box, Busy, Note, btnCls, inputCls, label, primaryBtn } from "./parts";

interface Row extends Pair {
  symbol: string;
  decimals: number;
  allowance: bigint;
  text: string;
  level: AllowanceLevel;
  spenderIsContract: boolean;
  problem?: string;
  tx?: string;
  revoking?: boolean;
}

export function EvmApprovals() {
  const { address: wallet, connect, chainId, network, customNetworks, switchNetwork } = useWalletStore();
  const net = useMemo(() => resolveNetwork(network, customNetworks), [network, customNetworks]);
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const parsed = useMemo(() => parsePairs(text), [text]);

  async function readRow(p: Pair, owner: Address): Promise<Row> {
    const pc = getViemPublicClient(network);
    try {
      const [allowance, symbol, decimals, code] = await Promise.all([
        pc.readContract({ address: p.token, abi: APPROVAL_ABI, functionName: "allowance", args: [owner, p.spender] }),
        pc.readContract({ address: p.token, abi: APPROVAL_ABI, functionName: "symbol" }).catch(() => "?"),
        pc.readContract({ address: p.token, abi: APPROVAL_ABI, functionName: "decimals" }).catch(() => 18),
        pc.getCode({ address: p.spender }),
      ]);
      const d = describeAllowance(allowance, Number(decimals));
      return { ...p, symbol: String(symbol), decimals: Number(decimals), allowance, text: d.text, level: d.level, spenderIsContract: !!code && code !== "0x" };
    } catch {
      return { ...p, symbol: "?", decimals: 18, allowance: BigInt(0), text: "", level: "none", spenderIsContract: false, problem: "That address isn't a token on this network (it has no allowance function)." };
    }
  }

  async function check() {
    setErr("");
    setRows([]);
    try {
      if (!wallet) throw new Error("Connect your wallet first.");
      if (parsed.errors.length || !parsed.pairs.length) throw new Error(parsed.errors[0] ?? "Add at least one line.");
      setBusy("Reading allowances…");
      setRows(await Promise.all(parsed.pairs.map((p) => readRow(p, wallet as Address))));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't read the allowances.");
    } finally {
      setBusy("");
    }
  }

  async function onRightChain() {
    if (chainId === net.chain.id) return true;
    await switchNetwork(network);
    for (let i = 0; i < 40; i++) {
      if (useWalletStore.getState().chainId === net.chain.id) return true;
      await new Promise((r) => setTimeout(r, 250));
    }
    setErr(`Switch your wallet to ${net.label} and try again.`);
    return false;
  }

  async function revoke(i: number) {
    setErr("");
    const r = rows[i];
    const patch = (x: Partial<Row>) => setRows((all) => all.map((row, k) => (k === i ? { ...row, ...x } : row)));
    try {
      if (!wallet) throw new Error("Connect your wallet first.");
      if (!(await onRightChain())) return;
      patch({ revoking: true });
      const pc = getViemPublicClient(network);
      const { request } = await pc.simulateContract({ address: r.token, abi: APPROVAL_ABI, functionName: "approve", args: [r.spender, BigInt(0)], account: wallet as Hex });
      const hash = await getViemWalletClient(wallet as Address, network).writeContract(request as never);
      await pc.waitForTransactionReceipt({ hash });
      const fresh = await readRow(r, wallet as Address);
      patch({ ...fresh, tx: hash, revoking: false });
    } catch (e) {
      patch({ revoking: false });
      setErr(/reject|denied|cancel/i.test(e instanceof Error ? e.message : String(e)) ? "Rejected in the wallet." : (revertReasonFrom(e) ?? "The revoke failed."));
    }
  }

  return (
    <div className="space-y-4 max-w-3xl" data-testid="evm-approvals">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        When you use an app, you often let a contract spend a token for you. Many apps ask for an <b>unlimited</b> allowance, which stays open after you leave, so a hacked or abandoned app can empty that token from your wallet. Check what you&apos;ve allowed and switch it off.
      </p>
      <div>
        <div className={label}>Lines of &quot;token address, spender address&quot; on {net.label}</div>
        <textarea className={inputCls + " w-full h-28 font-mono"} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} aria-label="Token and spender pairs" data-testid="appr-list" />
        <p className="text-[11px] text-[var(--text-tertiary)] mt-1">The spender is the app&apos;s contract. You can find it on your wallet&apos;s approval prompt or the app&apos;s docs. Flava can&apos;t list every approval you&apos;ve ever made, because that needs a log-indexing service.</p>
      </div>
      {parsed.errors.length > 0 && text.trim() !== "" && <ul>{parsed.errors.slice(0, 5).map((e) => <li key={e}><Note tone="error" testid="appr-errors">{e}</Note></li>)}</ul>}
      <div className="flex gap-2 items-center">
        {!wallet && <button className={btnCls} onClick={() => void connect()} data-testid="appr-connect">Connect wallet</button>}
        <button className={primaryBtn} disabled={!!busy || !wallet || parsed.errors.length > 0 || parsed.pairs.length === 0} onClick={() => void check()} data-testid="appr-check">
          <ShieldAlert size={13} /> Check
        </button>
        {wallet && <span className="text-[11px] font-mono text-[var(--text-tertiary)] break-all">{wallet}</span>}
      </div>
      {busy && <Busy>{busy}</Busy>}
      {err && <Note tone="error" testid="appr-error">{err}</Note>}
      {rows.length > 0 && (
        <div className="space-y-2" data-testid="appr-rows">
          {rows.map((r, i) => (
            <Box key={`${r.token}:${r.spender}`} testid={`appr-row-${i}`}>
              <div className="text-[12px] text-[var(--text-primary)]">
                <span className="font-mono">{r.symbol}</span> <span className="text-[var(--text-tertiary)]">to</span> <span className="font-mono break-all">{r.spender}</span>
              </div>
              {r.problem ? (
                <Note tone="error">{r.problem}</Note>
              ) : (
                <>
                  <div className="text-[12px]" data-testid={`appr-level-${i}`} style={{ color: r.level === "unlimited" ? "var(--accent-critical)" : r.level === "limited" ? "var(--accent-warn)" : "var(--accent-signal)" }}>
                    Allowance: {r.text}{r.level === "none" ? " (nothing can be spent)" : r.level === "unlimited" ? " (can spend everything you hold of this token)" : ""}
                  </div>
                  {!r.spenderIsContract && <Note tone="warn">The spender is a normal wallet, not an app&apos;s contract. If you didn&apos;t set this on purpose, revoke it.</Note>}
                  {r.level !== "none" && (
                    <button className={btnCls + " mt-1.5"} disabled={r.revoking} onClick={() => void revoke(i)} data-testid={`appr-revoke-${i}`}>
                      {r.revoking ? "Confirm in your wallet…" : "Revoke"}
                    </button>
                  )}
                  {r.tx && (explorerUrl(net) ? (
                    <a className="block text-[11px] text-[var(--text-secondary)] hover:underline mt-1" href={`${explorerUrl(net)}/tx/${r.tx}`} target="_blank" rel="noreferrer noopener" data-testid={`appr-tx-${i}`}>Revoked. View the transaction</a>
                  ) : (
                    <p className="text-[11px] text-[var(--text-secondary)] mt-1" data-testid={`appr-tx-${i}`}>Revoked (transaction {r.tx.slice(0, 12)}…).</p>
                  ))}
                </>
              )}
            </Box>
          ))}
        </div>
      )}
      <Note>Revoking costs a small network fee. It sets the allowance to zero; the app has to ask again next time you use it.</Note>
    </div>
  );
}
