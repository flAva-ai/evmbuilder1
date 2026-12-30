"use client";

import { useChainsVersion } from "@/lib/site-store";
import { useMemo, useState } from "react";
import { Globe2 } from "lucide-react";
import { guardedFetch } from "@/lib/api-client";
import { trackDeploy } from "@/lib/analytics";
import { enabledChains } from "@/lib/chains";
import { parseArgValue } from "@/lib/evm/args";
import { CREATE2_FACTORY, create2Warnings, factoryCalldata, initCodeFor, isInitSizeOk, normalizeSalt, predictCreate2, probeChain, type ChainProbe } from "@/lib/evm/create2";
import { explorerUrl, getViemPublicClient, getViemWalletClient, resolveNetwork, useWalletStore } from "@/lib/wallet-store";
import { Box, Busy, Note, Row, btnCls, inputCls, label, primaryBtn } from "./parts";

interface Compiled {
  abi: { type: string; inputs?: { name: string; type: string }[]; stateMutability?: string }[];
  bytecode: `0x${string}`;
}
type Status = { state: "idle" | "working" | "done" | "skipped" | "error"; text?: string; hash?: string };

export function EvmMultichain({ code, contractName }: { code: string; contractName: string }) {
  useChainsVersion();
  const { address: wallet, connect, customNetworks, switchNetwork } = useWalletStore();
  const nets = useMemo(() => [...enabledChains().map((c) => resolveNetwork(c.key, [])), ...customNetworks], [customNetworks]);
  const [salt, setSalt] = useState("flava-v1");
  const [args, setArgs] = useState<Record<string, string>>({});
  const [compiled, setCompiled] = useState<Compiled | null>(null);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [probes, setProbes] = useState<Record<string, ChainProbe>>({});
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  const warnings = useMemo(() => create2Warnings(code, contractName), [code, contractName]);
  const ctor = compiled?.abi.find((x) => x.type === "constructor");
  const payable = ctor?.stateMutability === "payable";

  const plan = useMemo(() => {
    if (!compiled) return null;
    try {
      const vals = (ctor?.inputs ?? []).map((i) => parseArgValue(i.type, args[i.name] ?? ""));
      const initCode = initCodeFor(compiled.bytecode, ctor?.inputs ?? [], vals);
      const s = normalizeSalt(salt);
      return { initCode, salt: s, address: predictCreate2(initCode, s), error: "" };
    } catch (e) {
      return { initCode: null, salt: null, address: "", error: e instanceof Error ? e.message.split("\n")[0] : "Check the constructor arguments." };
    }
  }, [compiled, ctor, args, salt]);

  const chosen = nets.filter((n) => picked[n.key]);
  const anyMainnet = chosen.some((n) => n.mainnet);
  const fail = (e: unknown) => setErr(e instanceof Error ? (e.message.split("\n")[0] ?? "Something went wrong.") : "Something went wrong.");

  async function compile() {
    setErr("");
    setBusy("Compiling…");
    setProbes({});
    setStatus({});
    try {
      const res = await guardedFetch("/api/compile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, contractName }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.details ? data.details.join("\n") : (data.error ?? "Compilation failed"));
      setCompiled(data);
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  }

  async function check() {
    if (!plan?.address) return;
    setErr("");
    setBusy("Checking the chains…");
    try {
      const out: Record<string, ChainProbe> = {};
      await Promise.all(chosen.map(async (n) => (out[n.key] = await probeChain(getViemPublicClient(n.key), plan.address))));
      setProbes(out);
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  }

  async function waitForChain(id: number) {
    for (let i = 0; i < 40; i++) {
      if (useWalletStore.getState().chainId === id) return true;
      await new Promise((r) => setTimeout(r, 250));
    }
    return false;
  }

  async function deployAll() {
    if (!wallet || !plan?.initCode || !plan.salt) return;
    setErr("");
    if (!isInitSizeOk(plan.initCode)) return setErr("The contract's creation code is over the 49,152 byte limit for deployment.");
    if (anyMainnet && !confirm) return setErr("Tick the box to confirm you are sending real funds on mainnet.");
    if (!chosen.length) return setErr("Pick at least one network.");
    setStatus({});
    const set = (k: string, s: Status) => setStatus((prev) => ({ ...prev, [k]: s }));
    for (const n of chosen) {
      try {
        set(n.key, { state: "working", text: "Checking…" });
        const pc = getViemPublicClient(n.key);
        const p = await probeChain(pc, plan.address);
        setProbes((prev) => ({ ...prev, [n.key]: p }));
        if (p.error) throw new Error(`Couldn't reach the network: ${p.error}`);
        if (p.alreadyDeployed) {
          set(n.key, { state: "skipped", text: "Already deployed at this address." });
          continue;
        }
        if (!p.factory) {
          set(n.key, { state: "skipped", text: "This chain doesn't have the CREATE2 factory, so the same address isn't possible here." });
          continue;
        }
        set(n.key, { state: "working", text: "Switch your wallet to this network…" });
        await switchNetwork(n.key);
        if (!(await waitForChain(n.chain.id))) throw new Error("The wallet didn't switch networks.");
        const data = factoryCalldata(plan.initCode, plan.salt);
        const value = payable ? BigInt(args.__value || "0") : BigInt(0);
        // Pre-flight: the factory swallows revert reasons, so an estimate that fails means the constructor would revert.
        try {
          await pc.estimateGas({ account: wallet as `0x${string}`, to: CREATE2_FACTORY, data, value });
        } catch {
          throw new Error("The constructor would revert on this chain (simulated first, nothing sent). Check the arguments.");
        }
        set(n.key, { state: "working", text: "Confirm in your wallet…" });
        const hash = await getViemWalletClient(wallet as `0x${string}`, n.key).sendTransaction({ to: CREATE2_FACTORY, data, value } as never);
        set(n.key, { state: "working", text: "Waiting for confirmation…", hash });
        const receipt = await pc.waitForTransactionReceipt({ hash });
        const after = await probeChain(pc, plan.address);
        const ok = receipt.status === "success" && after.alreadyDeployed;
        set(n.key, ok ? { state: "done", text: "Deployed.", hash } : { state: "error", text: "The transaction was mined but no contract appeared at the predicted address.", hash });
        trackDeploy({ family: "evm", network: n.custom ? "custom-l1" : n.key, ok, ref: plan.address, label: `${contractName} (CREATE2)` });
      } catch (e) {
        const msg = e instanceof Error ? (e.message.split("\n")[0] ?? "Failed") : "Failed";
        set(n.key, { state: "error", text: /reject|denied|cancel/i.test(msg) ? "Rejected in the wallet." : msg });
      }
    }
    // Leave the wallet on the network that is selected in the app.
    try {
      await switchNetwork(useWalletStore.getState().network);
    } catch {
      /* best effort */
    }
  }

  const groups = [
    { title: "Testnets", list: nets.filter((n) => !n.mainnet && !n.custom) },
    { title: "Mainnets", list: nets.filter((n) => n.mainnet && !n.custom) },
    ...(customNetworks.length ? [{ title: "Your networks", list: customNetworks }] : []),
  ];

  return (
    <div className="space-y-4" data-testid="evm-multichain">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        Deploy <span className="font-mono text-[var(--text-primary)]">{contractName}</span> to several chains at the <b>same address</b> using the standard CREATE2 factory (<span className="font-mono">{CREATE2_FACTORY.slice(0, 10)}…</span>). The address depends only on the factory, your salt and the contract&apos;s code and arguments, not on your wallet or the chain.
      </p>
      {warnings.map((w) => (
        <Note key={w} tone="warn" testid="mc-warning">{w}</Note>
      ))}

      <button className={btnCls} onClick={() => void compile()} disabled={!!busy} data-testid="mc-compile">{compiled ? "Recompile" : "Compile"}</button>

      {compiled && (
        <>
          <div>
            <div className={label}>Salt</div>
            <input className={inputCls} value={salt} onChange={(e) => setSalt(e.target.value)} placeholder="any text, or a 0x… 32-byte value" data-testid="mc-salt" />
            <p className="text-[10.5px] text-[var(--text-tertiary)] mt-1">Change the salt to get a different address. Use the same salt, code and arguments to get the same address on every chain.</p>
          </div>
          {(ctor?.inputs ?? []).map((i) => (
            <div key={i.name}>
              <div className={label}>{i.name} <span className="normal-case">{i.type}</span></div>
              <input className={inputCls} value={args[i.name] ?? ""} onChange={(e) => setArgs({ ...args, [i.name]: e.target.value })} placeholder={i.type} data-testid={`mc-arg-${i.name}`} />
            </div>
          ))}
          {payable && (
            <div>
              <div className={label}>Value sent to the constructor (wei)</div>
              <input className={inputCls} value={args.__value ?? ""} onChange={(e) => setArgs({ ...args, __value: e.target.value })} placeholder="0" />
            </div>
          )}
          {plan?.error ? <Note tone="error">{plan.error}</Note> : plan?.address ? (
            <Box testid="mc-predicted">
              <Row k="Address on every chain"><span className="font-mono break-all" data-testid="mc-address">{plan.address}</span></Row>
            </Box>
          ) : null}

          <div className="space-y-3">
            {groups.map((g) => (
              <div key={g.title}>
                <div className={label}>{g.title}</div>
                <div className="grid sm:grid-cols-2 gap-1.5">
                  {g.list.map((n) => {
                    const p = probes[n.key];
                    const s = status[n.key];
                    return (
                      <label key={n.key} className="flex items-start gap-2 text-[12px] text-[var(--text-secondary)] rounded-md border border-[var(--border-hairline)] px-2.5 py-1.5" data-testid={`mc-net-${n.key}`}>
                        <input type="checkbox" className="mt-0.5" checked={!!picked[n.key]} onChange={(e) => setPicked({ ...picked, [n.key]: e.target.checked })} data-testid={`mc-pick-${n.key}`} />
                        <span className="min-w-0">
                          <span className="text-[var(--text-primary)]">{n.label}</span>
                          {p && !s && (
                            <span className="block text-[10.5px] text-[var(--text-tertiary)]" data-testid={`mc-probe-${n.key}`}>
                              {p.error ? p.error : !p.factory ? "No CREATE2 factory here" : p.alreadyDeployed ? "Already deployed" : "Ready"}
                            </span>
                          )}
                          {s && (
                            <span className="block text-[10.5px]" style={{ color: s.state === "error" ? "var(--accent-critical)" : s.state === "done" ? "var(--accent-signal)" : "var(--text-tertiary)" }} data-testid={`mc-status-${n.key}`} data-state={s.state}>
                              {s.text}
                              {s.hash && explorerUrl(n) && (
                                <>
                                  {" "}
                                  <a className="underline" href={`${explorerUrl(n)}/tx/${s.hash}`} target="_blank" rel="noreferrer">tx</a>
                                </>
                              )}
                            </span>
                          )}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {anyMainnet && (
            <label className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
              <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} data-testid="mc-confirm" /> I understand this sends real funds on the mainnets I ticked, and a contract can&apos;t be undone.
            </label>
          )}

          <div className="flex flex-wrap gap-2 items-center">
            <button className={btnCls} onClick={() => void check()} disabled={!!busy || !chosen.length || !plan?.address} data-testid="mc-check">Check chains</button>
            {wallet ? (
              <button className={primaryBtn} onClick={() => void deployAll()} disabled={!!busy || !chosen.length || !plan?.initCode} data-testid="mc-deploy">
                <Globe2 size={13} /> Deploy to {chosen.length || "selected"} {chosen.length === 1 ? "network" : "networks"}
              </button>
            ) : (
              <button className={primaryBtn} onClick={() => void connect()} data-testid="mc-connect">Connect wallet</button>
            )}
            {busy && <Busy>{busy}</Busy>}
          </div>
        </>
      )}
      {err && <Note tone="error" testid="mc-error">{err}</Note>}
      <p className="text-[10.5px] text-[var(--text-tertiary)]">Your wallet asks you to switch network and sign once per chain. A chain without the factory is skipped, and a chain where the address already has code is left alone.</p>
    </div>
  );
}
