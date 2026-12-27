"use client";

import { useEffect, useMemo, useState } from "react";
import { Send } from "lucide-react";
import { formatUnits, getAddress, isAddress, type Hex } from "viem";
import { guardedFetch } from "@/lib/api-client";
import { revertReasonFrom } from "@/lib/evm/simulate";
import { parseAirdropCsv } from "@/lib/evm/merkle";
import { BATCH_DEFAULT, ERC20_ABI, MULTISEND_ABI, MULTISEND_NAME, MULTISEND_SOURCE, chunkRows, knownMultisend, multisendReason, rememberMultisend, sumRows } from "@/lib/evm/multisend";
import { explorerUrl, getViemPublicClient, getViemWalletClient, resolveNetwork, useWalletStore } from "@/lib/wallet-store";
import { Box, Busy, Note, btnCls, inputCls, label, primaryBtn } from "./parts";

type Mode = "ether" | "token";
interface TokenInfo {
  symbol: string;
  decimals: number;
  balance: bigint;
  allowance: bigint;
}
interface BatchStatus {
  state: "pending" | "working" | "done" | "error";
  text: string;
  hash?: string;
}

export function EvmMultisend() {
  const { address: wallet, connect, chainId, network, customNetworks, switchNetwork } = useWalletStore();
  const net = useMemo(() => resolveNetwork(network, customNetworks), [network, customNetworks]);
  const symbol = net.chain.nativeCurrency.symbol;
  const [mode, setMode] = useState<Mode>("ether");
  const [tokenAddr, setTokenAddr] = useState("");
  const [token, setToken] = useState<TokenInfo | null>(null);
  const [csv, setCsv] = useState("");
  const [batchSize, setBatchSize] = useState(String(BATCH_DEFAULT.ether));
  const [ms, setMs] = useState("");
  const [msCode, setMsCode] = useState<"unknown" | "ok" | "missing">("unknown");
  const [balance, setBalance] = useState<bigint | null>(null);
  const [contracts, setContracts] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [batches, setBatches] = useState<BatchStatus[]>([]);

  const decimals = mode === "ether" ? 18 : (token?.decimals ?? 18);
  const parsed = useMemo(() => parseAirdropCsv(csv, decimals), [csv, decimals]);
  const total = useMemo(() => sumRows(parsed.rows), [parsed.rows]);
  const size = Math.min(500, Math.max(1, Math.floor(Number(batchSize)) || 1));
  const groups = useMemo(() => chunkRows(parsed.rows, size), [parsed.rows, size]);
  const unit = mode === "ether" ? symbol : (token?.symbol ?? "tokens");
  const fmt = (v: bigint) => formatUnits(v, decimals);
  const fail = (e: unknown) => setErr(multisendReason(e) ?? revertReasonFrom(e) ?? (e instanceof Error ? (e as { shortMessage?: string }).shortMessage ?? e.message.split("\n")[0] : "Something went wrong."));

  // Remember per chain; reload when the network or wallet changes.
  useEffect(() => {
    const t = setTimeout(() => {
      setMs(knownMultisend(net.chain.id));
      setBatches([]);
      setToken(null);
      setErr("");
    }, 0);
    return () => clearTimeout(t);
  }, [net.chain.id]);

  useEffect(() => {
    let live = true;
    if (!ms || !isAddress(ms)) {
      const t = setTimeout(() => live && setMsCode("unknown"), 0);
      return () => {
        live = false;
        clearTimeout(t);
      };
    }
    getViemPublicClient(network)
      .getCode({ address: ms as Hex })
      .then((c) => live && setMsCode(c && c !== "0x" ? "ok" : "missing"))
      .catch(() => live && setMsCode("unknown"));
    return () => {
      live = false;
    };
  }, [ms, network]);

  useEffect(() => {
    if (!wallet) return;
    let live = true;
    getViemPublicClient(network)
      .getBalance({ address: wallet as Hex })
      .then((b) => live && setBalance(b))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [wallet, network, batches]);

  // Warn about recipients that are contracts (ether only): they may refuse the payment.
  useEffect(() => {
    if (mode !== "ether" || !parsed.rows.length) {
      const t = setTimeout(() => setContracts(0), 0);
      return () => clearTimeout(t);
    }
    let live = true;
    const pc = getViemPublicClient(network);
    Promise.all(parsed.rows.slice(0, 300).map((r) => pc.getCode({ address: r.address as Hex }).then((c) => Boolean(c && c !== "0x")).catch(() => false))).then((x) => live && setContracts(x.filter(Boolean).length));
    return () => {
      live = false;
    };
  }, [parsed.rows, mode, network]);

  async function loadToken() {
    setErr("");
    if (!isAddress(tokenAddr)) return setErr("Enter the token's contract address.");
    setBusy("Reading the token…");
    try {
      const pc = getViemPublicClient(network);
      const a = getAddress(tokenAddr);
      const [sym, dec] = await Promise.all([pc.readContract({ address: a, abi: ERC20_ABI, functionName: "symbol" }), pc.readContract({ address: a, abi: ERC20_ABI, functionName: "decimals" })]);
      const me = (wallet ?? "0x0000000000000000000000000000000000000000") as Hex;
      const [bal, allow] = await Promise.all([
        pc.readContract({ address: a, abi: ERC20_ABI, functionName: "balanceOf", args: [me] }),
        ms && isAddress(ms) ? pc.readContract({ address: a, abi: ERC20_ABI, functionName: "allowance", args: [me, ms as Hex] }) : Promise.resolve(BigInt(0)),
      ]);
      setToken({ symbol: String(sym), decimals: Number(dec), balance: bal as bigint, allowance: allow as bigint });
    } catch {
      setToken(null);
      setErr("That address doesn't look like an ERC-20 token on this network.");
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

  async function deployContract() {
    setErr("");
    if (!wallet) return;
    if (net.mainnet && !confirm) return setErr("Tick the box to confirm you are using real funds on mainnet.");
    setBusy("Compiling…");
    try {
      const res = await guardedFetch("/api/compile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: MULTISEND_SOURCE, contractName: MULTISEND_NAME }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Compilation failed");
      if (!(await onRightChain())) return;
      setBusy("Confirm in your wallet…");
      const hash = await getViemWalletClient(wallet as Hex, network).deployContract({ abi: data.abi, bytecode: data.bytecode, args: [] } as never);
      setBusy("Waiting for confirmation…");
      const r = await getViemPublicClient(network).waitForTransactionReceipt({ hash });
      if (r.status !== "success" || !r.contractAddress) throw new Error("The deployment didn't go through.");
      rememberMultisend(net.chain.id, r.contractAddress);
      setMs(r.contractAddress);
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  }

  const need = mode === "token" ? total : BigInt(0);
  const held = mode === "ether" ? balance : (token?.balance ?? null);
  const short = parsed.rows.length > 0 && held !== null && held < total;
  const needsApproval = !short && mode === "token" && token !== null && token.allowance < need;
  const rejected = (e: unknown) => /reject|denied|cancel/i.test(e instanceof Error ? e.message : String(e));

  async function approve() {
    setErr("");
    if (!wallet || !token || !isAddress(tokenAddr) || !isAddress(ms)) return;
    setBusy("Confirm the approval in your wallet…");
    try {
      if (!(await onRightChain())) return;
      const hash = await getViemWalletClient(wallet as Hex, network).writeContract({ address: getAddress(tokenAddr), abi: ERC20_ABI, functionName: "approve", args: [ms as Hex, total] } as never);
      await getViemPublicClient(network).waitForTransactionReceipt({ hash });
      await loadToken();
    } catch (e) {
      setErr(rejected(e) ? "Rejected in the wallet." : (revertReasonFrom(e) ?? "The approval failed."));
    } finally {
      setBusy("");
    }
  }

  async function sendAll() {
    setErr("");
    if (!wallet || !isAddress(ms)) return;
    if (!parsed.rows.length) return setErr("Add at least one recipient.");
    if (parsed.problems.length) return setErr("Fix the lines listed above first.");
    if (net.mainnet && !confirm) return setErr("Tick the box to confirm you are sending real funds on mainnet.");
    if (mode === "ether" && balance !== null && balance < total) return setErr(`Your balance is ${formatUnits(balance, 18)} ${symbol}, less than the ${fmt(total)} you are sending (plus fees).`);
    if (mode === "token" && token && token.balance < total) return setErr(`You hold ${fmt(token.balance)} ${token.symbol}, less than the ${fmt(total)} you are sending.`);
    if (!(await onRightChain())) return;
    const pc = getViemPublicClient(network);
    const wc = getViemWalletClient(wallet as Hex, network);
    const set = (i: number, s: BatchStatus) => setBatches((prev) => prev.map((b, k) => (k === i ? s : b)));
    setBatches(groups.map((g, i) => ({ state: "pending", text: `Batch ${i + 1}: ${g.length} recipient${g.length === 1 ? "" : "s"}` })));
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      const to = g.map((r) => r.address as Hex);
      const amounts = g.map((r) => r.amount);
      const value = sumRows(g);
      const request =
        mode === "ether"
          ? ({ address: ms as Hex, abi: MULTISEND_ABI, functionName: "sendEther", args: [to, amounts], value } as const)
          : ({ address: ms as Hex, abi: MULTISEND_ABI, functionName: "sendToken", args: [getAddress(tokenAddr), to, amounts] } as const);
      try {
        set(i, { state: "working", text: `Batch ${i + 1}: checking first…` });
        await pc.simulateContract({ ...request, account: wallet as Hex } as never);
        set(i, { state: "working", text: `Batch ${i + 1}: confirm in your wallet…` });
        const hash = await wc.writeContract(request as never);
        set(i, { state: "working", text: `Batch ${i + 1}: waiting for confirmation…`, hash });
        const r = await pc.waitForTransactionReceipt({ hash });
        if (r.status !== "success") throw new Error("The transaction failed on chain.");
        set(i, { state: "done", text: `Batch ${i + 1}: sent to ${g.length}.`, hash });
      } catch (e) {
        const msg = rejected(e) ? "Rejected in the wallet." : (multisendReason(e) ?? revertReasonFrom(e) ?? (e as { shortMessage?: string }).shortMessage ?? "Failed.");
        set(i, { state: "error", text: `Batch ${i + 1}: ${msg} Nothing in this batch was sent.` });
        break;
      }
    }
    if (mode === "token") void loadToken();
  }

  const ready = !!wallet && isAddress(ms) && msCode === "ok" && parsed.rows.length > 0;

  return (
    <div className="space-y-4 max-w-3xl" data-testid="evm-multisend">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        Pay many addresses at once. Paste a list, and Flava sends it in batches through a small contract that holds nothing between transactions. Each batch is checked before your wallet is asked, and a batch either pays everyone in it or no one.
      </p>
      {!wallet ? (
        <button className={primaryBtn} onClick={() => void connect()} data-testid="ms-connect">Connect wallet</button>
      ) : (
        <p className="text-[11.5px] text-[var(--text-tertiary)]">
          On <span className="text-[var(--text-primary)]">{net.label}</span>
          {balance !== null && <> · you hold <span data-testid="ms-balance">{formatUnits(balance, 18)}</span> {symbol}</>}
        </p>
      )}

      <div className="flex gap-2">
        {(["ether", "token"] as const).map((m) => (
          <button
            key={m}
            className={`${btnCls} ${mode === m ? "!border-[var(--accent-avax)] !text-[var(--text-primary)]" : ""}`}
            onClick={() => {
              setMode(m);
              setBatchSize(String(BATCH_DEFAULT[m]));
              setBatches([]);
              setErr("");
            }}
            data-testid={`ms-mode-${m}`}
          >
            {m === "ether" ? symbol : "ERC-20 token"}
          </button>
        ))}
      </div>

      <div>
        <div className={label}>Batch contract on {net.label}</div>
        <div className="flex gap-2">
          <input className={inputCls} value={ms} onChange={(e) => setMs(e.target.value.trim())} placeholder="0x… (deploy one below, or paste yours)" spellCheck={false} data-testid="ms-address" />
          <button className={btnCls} onClick={() => void deployContract()} disabled={!wallet || !!busy || msCode === "ok"} data-testid="ms-deploy">Deploy</button>
        </div>
        <Note tone={msCode === "missing" ? "warn" : "info"} testid="ms-address-note">
          {msCode === "ok" ? "Found on this network." : msCode === "missing" ? "No contract at that address on this network." : "Deploy once per network (about the cost of a small contract). It has no owner and can't hold your funds."}
        </Note>
      </div>

      {mode === "token" && (
        <div>
          <div className={label}>Token</div>
          <div className="flex gap-2">
            <input className={inputCls} value={tokenAddr} onChange={(e) => setTokenAddr(e.target.value.trim())} placeholder="Token address 0x…" spellCheck={false} data-testid="ms-token" />
            <button className={btnCls} onClick={() => void loadToken()} disabled={!!busy} data-testid="ms-token-load">Read</button>
          </div>
          {token && (
            <p className="text-[11.5px] text-[var(--text-secondary)] mt-1" data-testid="ms-token-info">
              {token.symbol} · {token.decimals} decimals · you hold {fmt(token.balance)} · approved for the batch contract: {fmt(token.allowance)}
            </p>
          )}
        </div>
      )}

      <div>
        <div className={label}>Recipients (address,amount per line, amounts in {unit})</div>
        <textarea className={`${inputCls} w-full h-32 resize-y`} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={"0xabc…,1.5\n0xdef…,20"} spellCheck={false} data-testid="ms-csv" />
        {parsed.problems.length > 0 && (
          <ul className="mt-1 space-y-0.5" data-testid="ms-problems">
            {parsed.problems.slice(0, 6).map((p) => (
              <li key={p} className="text-[11px] text-[var(--accent-warn)]">{p}</li>
            ))}
            {parsed.problems.length > 6 && <li className="text-[11px] text-[var(--text-tertiary)]">…and {parsed.problems.length - 6} more.</li>}
          </ul>
        )}
      </div>

      <div className="flex items-center gap-2">
        <div className={label + " !mb-0"}>Recipients per transaction</div>
        <input className={`${inputCls} !flex-none w-20`} value={batchSize} onChange={(e) => setBatchSize(e.target.value)} inputMode="numeric" data-testid="ms-batch" />
      </div>

      {parsed.rows.length > 0 && (
        <Box testid="ms-summary">
          <div className="text-[12px] text-[var(--text-primary)]">
            {parsed.rows.length} recipient{parsed.rows.length === 1 ? "" : "s"} · {fmt(total)} {unit} · {groups.length} transaction{groups.length === 1 ? "" : "s"}
          </div>
          {mode === "ether" && contracts > 0 && (
            <p className="text-[11px] text-[var(--accent-warn)] mt-1" data-testid="ms-contracts">
              {contracts} recipient{contracts === 1 ? " is a contract" : "s are contracts"}. If one refuses ether, the batch it is in is cancelled (you will be told which one).
            </p>
          )}
        </Box>
      )}

      {short && (
        <Note tone="warn" testid="ms-short">
          You hold {fmt(held ?? BigInt(0))} {unit}, less than the {fmt(total)} in this list{mode === "ether" ? " (and fees come on top)" : ""}.
        </Note>
      )}
      {needsApproval && (
        <div className="flex items-center gap-2">
          <Note tone="warn" testid="ms-needs-approval">The batch contract must be approved for {fmt(total)} {token?.symbol} first.</Note>
          <button className={btnCls} onClick={() => void approve()} disabled={!!busy || !isAddress(ms) || msCode !== "ok"} data-testid="ms-approve">Approve</button>
        </div>
      )}

      {net.mainnet && (
        <label className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
          <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} data-testid="ms-confirm" />
          I understand this sends real funds on {net.label}.
        </label>
      )}

      <div className="flex items-center gap-2">
        <button className={primaryBtn} onClick={() => void sendAll()} disabled={!ready || !!busy || short || needsApproval || batches.some((b) => b.state === "working")} data-testid="ms-send">
          <Send size={12} /> Send
        </button>
        {busy && <Busy>{busy}</Busy>}
      </div>
      {err && <Note tone="error" testid="ms-error">{err}</Note>}

      {batches.length > 0 && (
        <ul className="space-y-1" data-testid="ms-status">
          {batches.map((b, i) => (
            <li key={i} className="text-[11.5px]" style={{ color: b.state === "error" ? "var(--accent-critical)" : b.state === "done" ? "var(--accent-signal)" : "var(--text-tertiary)" }} data-state={b.state} data-testid={`ms-batch-${i}`}>
              {b.text}
              {b.hash && explorerUrl(net) && (
                <>
                  {" "}
                  <a className="underline" href={`${explorerUrl(net)}/tx/${b.hash}`} target="_blank" rel="noreferrer">tx</a>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {batches.length > 0 && batches.every((b) => b.state === "done") && (
        <Note tone="ok" testid="ms-done">All {parsed.rows.length} sent ({fmt(total)} {unit}).</Note>
      )}
    </div>
  );
}
