"use client";

import { useMemo, useState } from "react";
import { encodeAbiParameters, encodeFunctionData, getAddress, isAddress, type Abi, type Hex } from "viem";
import { Copy, Layers, Wallet } from "lucide-react";
import { guardedFetch } from "@/lib/api-client";
import { useInteractStore } from "@/lib/evm/interact-store";
import { parseArgValue } from "@/lib/evm/args";
import { ADMIN_SLOT, IMPLEMENTATION_SLOT, PROXY_ADMIN_ABI, PROXY_WRAPPERS, UUPS_ABI, UUPS_EXAMPLE, checkUpgradeReadiness, classifyProxy, type ProxyKind } from "@/lib/evm/upgrade";
import { explorerUrl, getViemPublicClient, getViemWalletClient, resolveNetwork, useWalletStore } from "@/lib/wallet-store";
import { Box, Busy, Note, Row, btnCls, inputCls, label, primaryBtn } from "./parts";

interface AbiFn {
  type: string;
  name?: string;
  inputs?: { name: string; type: string }[];
}

const short = (a: string) => `${a.slice(0, 8)}…${a.slice(-6)}`;

export function EvmUpgrade({ code, contractName }: { code: string; contractName: string }) {
  const { address: wallet, network, chainId, connect, customNetworks } = useWalletStore();
  const net = resolveNetwork(network, customNetworks);
  const onNetwork = !!wallet && chainId === net.chain.id;
  const deployed = useInteractStore();
  const readiness = useMemo(() => checkUpgradeReadiness(code, contractName), [code, contractName]);

  const [style, setStyle] = useState<"uups" | "transparent">(readiness.style === "transparent" ? "transparent" : "uups");
  const [impl, setImpl] = useState(deployed.address ?? "");
  const initFns = ((deployed.abiName === contractName ? deployed.abi : null) as unknown as AbiFn[] | null)?.filter((f) => f.type === "function" && /^initiali[sz]e/i.test(f.name ?? "")) ?? [];
  const [initName, setInitName] = useState<string>(initFns[0]?.name ?? "");
  const [initVals, setInitVals] = useState<Record<string, string>>({});
  const [rawInit, setRawInit] = useState("");
  const [owner, setOwner] = useState(wallet ?? "");
  const [confirm, setConfirm] = useState(false);

  const [proxy, setProxy] = useState("");
  const [info, setInfo] = useState<{ kind: ProxyKind; implementation: string; admin: string; owner: string } | null>(null);
  const [newImpl, setNewImpl] = useState("");
  const [upData, setUpData] = useState("");
  const [newOwner, setNewOwner] = useState("");

  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{ text: string; hash?: string } | null>(null);

  const initFn = initFns.find((f) => f.name === initName);
  const fail = (e: unknown) => setErr(e instanceof Error ? (e.message.split("\n")[0] ?? "Something went wrong.") : "Something went wrong.");
  const guard = () => {
    if (!wallet) throw new Error("Connect your wallet first.");
    if (!onNetwork) throw new Error(`Switch your wallet to ${net.label}.`);
    if (net.mainnet && !confirm) throw new Error("Tick the box to confirm you are sending real funds on mainnet.");
  };
  const link = (hash: string) => {
    const base = explorerUrl(net);
    return base ? `${base}/tx/${hash}` : undefined;
  };

  function initCalldata(): Hex {
    if (!initName) return (rawInit.trim() || "0x") as Hex;
    if (!initFn) throw new Error("Pick an initialize function.");
    const args = (initFn.inputs ?? []).map((i) => parseArgValue(i.type, initVals[i.name] ?? ""));
    return encodeFunctionData({ abi: deployed.abi as Abi, functionName: initName, args } as never);
  }

  async function deployProxy() {
    setErr("");
    setDone(null);
    try {
      guard();
      if (!isAddress(impl)) throw new Error("Enter the address of the deployed implementation (deploy the contract from the Deploy tab first).");
      if (style === "transparent" && !isAddress(owner)) throw new Error("Enter the address that will own the proxy admin.");
      const data = initCalldata();
      setBusy("Compiling the proxy…");
      const res = await guardedFetch("/api/compile", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: PROXY_WRAPPERS[style], contractName: style === "uups" ? "FlavaUUPSProxy" : "FlavaTransparentProxy" }),
      });
      const j = (await res.json()) as { abi?: Abi; bytecode?: Hex; error?: string; details?: string[] };
      if (!res.ok || !j.abi || !j.bytecode) throw new Error(j.details?.[0] ?? j.error ?? "Couldn't compile the proxy.");
      setBusy("Confirm in your wallet…");
      const wc = getViemWalletClient(wallet as `0x${string}`, network);
      const args = style === "uups" ? [getAddress(impl), data] : [getAddress(impl), getAddress(owner), data];
      const hash = await wc.deployContract({ abi: j.abi, bytecode: j.bytecode, args } as never);
      setBusy("Waiting for the network…");
      const rc = await getViemPublicClient(network).waitForTransactionReceipt({ hash });
      if (!rc.contractAddress || rc.status !== "success") throw new Error("The proxy deployment failed on chain.");
      setProxy(rc.contractAddress);
      // Interact now talks to the proxy using the implementation's ABI.
      let ctor = "";
      try {
        ctor = encodeAbiParameters(((j.abi as unknown as { type: string; inputs: never[] }[]).find((x) => x.type === "constructor")?.inputs ?? []) as never, args as never).slice(2);
      } catch {
        ctor = "";
      }
      useInteractStore.getState().setDeployed(rc.contractAddress, network, ctor);
      setDone({ text: `Proxy deployed at ${rc.contractAddress}. Use this address for the app and Interact; the implementation address changes with each upgrade.`, hash });
      setInfo(null);
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  }

  async function inspect(p = proxy, keepResult = false) {
    setErr("");
    if (!keepResult) setDone(null);
    try {
      if (!isAddress(p)) throw new Error("Enter the proxy address (0x…).");
      setBusy("Reading the proxy…");
      const pc = getViemPublicClient(network);
      const [i, a] = await Promise.all([pc.getStorageAt({ address: getAddress(p), slot: IMPLEMENTATION_SLOT }), pc.getStorageAt({ address: getAddress(p), slot: ADMIN_SLOT })]);
      const c = classifyProxy(i ?? null, a ?? null);
      if (c.kind === "none") {
        setInfo(null);
        throw new Error(`No proxy found at that address on ${net.label}. Check the network and the address (it must be the proxy, not the implementation).`);
      }
      let own = "";
      try {
        const target = c.kind === "transparent" ? c.admin : getAddress(p);
        own = (await pc.readContract({ address: getAddress(target), abi: UUPS_ABI, functionName: "owner" })) as string;
      } catch {
        own = "";
      }
      setInfo({ ...c, owner: own });
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  }

  async function send(kind: "upgrade" | "transfer") {
    setErr("");
    setDone(null);
    try {
      guard();
      if (!info) throw new Error("Read the proxy first.");
      const wc = getViemWalletClient(wallet as `0x${string}`, network);
      let hash: Hex;
      if (kind === "upgrade") {
        if (!isAddress(newImpl)) throw new Error("Enter the new implementation address.");
        if (newImpl.toLowerCase() === info.implementation.toLowerCase()) throw new Error("That is already the current implementation.");
        const data = (upData.trim() || "0x") as Hex;
        if (!/^0x([0-9a-fA-F]{2})*$/.test(data)) throw new Error("Call data must be hex.");
        setBusy("Confirm in your wallet…");
        hash =
          info.kind === "uups"
            ? await wc.writeContract({ address: getAddress(proxy), abi: UUPS_ABI, functionName: "upgradeToAndCall", args: [getAddress(newImpl), data] } as never)
            : await wc.writeContract({ address: getAddress(info.admin), abi: PROXY_ADMIN_ABI, functionName: "upgradeAndCall", args: [getAddress(proxy), getAddress(newImpl), data] } as never);
      } else {
        if (!isAddress(newOwner)) throw new Error("Enter the new owner address.");
        setBusy("Confirm in your wallet…");
        hash = await wc.writeContract({ address: getAddress(info.kind === "transparent" ? info.admin : proxy), abi: info.kind === "transparent" ? PROXY_ADMIN_ABI : UUPS_ABI, functionName: "transferOwnership", args: [getAddress(newOwner)] } as never);
      }
      setBusy("Waiting for the network…");
      const rc = await getViemPublicClient(network).waitForTransactionReceipt({ hash });
      if (rc.status !== "success") throw new Error("The transaction failed on chain. Only the owner can upgrade; check you are connected as the owner.");
      setDone({ text: kind === "upgrade" ? "Upgraded." : "Ownership transferred.", hash });
      await inspect(proxy, true);
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-5 max-w-3xl" data-testid="evm-upgrade">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        A proxy keeps your contract&apos;s address and data fixed while the code behind it can be replaced. Check the code is ready, deploy a proxy for it, then upgrade later without moving users.
      </p>

      <div>
        <div className={label}>Upgrade readiness for {contractName}</div>
        <Box testid="upg-readiness">
          <ul className="space-y-1.5">
            {readiness.items.map((i) => (
              <li key={i.text}>
                <Note tone={i.level === "problem" ? "error" : i.level === "warning" ? "warn" : "ok"}>
                  <b>{i.level === "problem" ? "Fix: " : i.level === "warning" ? "Check: " : "Good: "}</b>
                  {i.text}
                </Note>
              </li>
            ))}
          </ul>
        </Box>
        <details className="mt-2">
          <summary className="text-[11.5px] text-[var(--text-secondary)] cursor-pointer">Starting point: an upgradeable token (paste it into Import)</summary>
          <div className="mt-2 space-y-1.5">
            <button className={btnCls} onClick={() => void navigator.clipboard.writeText(UUPS_EXAMPLE).catch(() => {})}>
              <Copy size={12} /> Copy example
            </button>
            <pre className="text-[11px] font-mono text-[var(--text-secondary)] bg-[var(--bg-void)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 overflow-auto thin-scroll max-h-72">{UUPS_EXAMPLE}</pre>
          </div>
        </details>
      </div>

      {!wallet ? (
        <div className="flex items-center gap-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 py-3">
          <Wallet size={15} className="text-[var(--text-tertiary)] shrink-0" />
          <p className="text-[12px] text-[var(--text-secondary)] flex-1">Connect a wallet to deploy or upgrade a proxy on {net.label}.</p>
          <button className={primaryBtn} onClick={connect}>Connect</button>
        </div>
      ) : (
        !onNetwork && <Note tone="warn">Your wallet is on a different network. Switch it to {net.label} (use the Deploy tab&apos;s network picker).</Note>
      )}
      {net.mainnet && (
        <label className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
          <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} data-testid="upg-confirm" /> I understand this sends real funds on {net.label}.
        </label>
      )}

      <div className="space-y-3">
        <div className={label}>1. Deploy a proxy</div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <div className={label}>Type</div>
            <select className={inputCls + " w-full flex-none"} value={style} onChange={(e) => setStyle(e.target.value as "uups" | "transparent")} data-testid="upg-style">
              <option value="uups">UUPS (upgrade logic lives in the contract)</option>
              <option value="transparent">Transparent (separate ProxyAdmin)</option>
            </select>
          </div>
          <div>
            <div className={label}>Implementation address</div>
            <input className={inputCls + " w-full"} value={impl} onChange={(e) => setImpl(e.target.value)} placeholder="0x… deployed from the Deploy tab" data-testid="upg-impl" />
          </div>
          {style === "transparent" && (
            <div className="sm:col-span-2">
              <div className={label}>ProxyAdmin owner (can upgrade)</div>
              <input className={inputCls + " w-full"} value={owner} onChange={(e) => setOwner(e.target.value)} data-testid="upg-owner" />
            </div>
          )}
          <div className="sm:col-span-2">
            <div className={label}>Setup call</div>
            {initFns.length > 0 ? (
              <select className={inputCls + " w-full flex-none"} value={initName} onChange={(e) => setInitName(e.target.value)} data-testid="upg-initfn">
                {initFns.map((f) => (
                  <option key={f.name} value={f.name}>{f.name}({(f.inputs ?? []).map((i) => i.type).join(", ")})</option>
                ))}
                <option value="">None, or raw call data</option>
              </select>
            ) : (
              <p className="text-[11px] text-[var(--text-tertiary)] mb-1">Compile the contract in the Deploy tab to pick its initialize function here, or paste encoded call data.</p>
            )}
          </div>
          {initFn?.inputs?.map((i) => (
            <div key={i.name}>
              <div className={label}>{i.name || i.type} ({i.type})</div>
              <input className={inputCls + " w-full"} value={initVals[i.name] ?? ""} onChange={(e) => setInitVals({ ...initVals, [i.name]: e.target.value })} data-testid={`upg-init-${i.name}`} />
            </div>
          ))}
          {!initName && (
            <div className="sm:col-span-2">
              <input className={inputCls + " w-full"} value={rawInit} onChange={(e) => setRawInit(e.target.value)} placeholder="0x (optional encoded initialize call)" data-testid="upg-rawinit" />
            </div>
          )}
        </div>
        <button className={primaryBtn} disabled={!!busy} onClick={() => void deployProxy()} data-testid="upg-deploy">
          <Layers size={13} /> Deploy proxy
        </button>
      </div>

      <div className="space-y-3">
        <div className={label}>2. Manage a proxy</div>
        <div className="flex gap-2">
          <input className={inputCls} value={proxy} onChange={(e) => setProxy(e.target.value)} placeholder="Proxy address 0x…" data-testid="upg-proxy" />
          <button className={btnCls} disabled={!!busy} onClick={() => void inspect()} data-testid="upg-inspect">Read</button>
        </div>
        {info && (
          <>
            <Box testid="upg-info">
              <Row k="Type" testid="upg-kind">{info.kind === "uups" ? "UUPS proxy" : "Transparent proxy"}</Row>
              <Row k="Implementation" testid="upg-cur-impl">{info.implementation}</Row>
              {info.kind === "transparent" && <Row k="ProxyAdmin">{info.admin}</Row>}
              <Row k="Owner" testid="upg-cur-owner">{info.owner || "not readable"}</Row>
            </Box>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <div className={label}>New implementation</div>
                <input className={inputCls + " w-full"} value={newImpl} onChange={(e) => setNewImpl(e.target.value)} placeholder="0x… deployed new version" data-testid="upg-newimpl" />
              </div>
              <div>
                <div className={label}>Call data (optional)</div>
                <input className={inputCls + " w-full"} value={upData} onChange={(e) => setUpData(e.target.value)} placeholder="0x" data-testid="upg-updata" />
              </div>
            </div>
            <button className={primaryBtn} disabled={!!busy} onClick={() => void send("upgrade")} data-testid="upg-upgrade">Upgrade</button>
            <Note>Only the owner can upgrade. Keep the same variables in the same order and add new ones at the end; reordering corrupts stored data.</Note>
            <div className="flex gap-2 items-end">
              <div className="flex-1">
                <div className={label}>Transfer ownership to</div>
                <input className={inputCls + " w-full"} value={newOwner} onChange={(e) => setNewOwner(e.target.value)} placeholder="0x… (a multisig is safest)" data-testid="upg-newowner" />
              </div>
              <button className={btnCls} disabled={!!busy} onClick={() => void send("transfer")} data-testid="upg-transfer">Transfer</button>
            </div>
          </>
        )}
      </div>

      {busy && <Busy>{busy}</Busy>}
      {err && <Note tone="error" testid="upg-error">{err}</Note>}
      {done && (
        <Box testid="upg-done">
          <Note tone="ok">{done.text}</Note>
          {done.hash && (
            <p className="text-[11px] font-mono text-[var(--text-tertiary)] mt-1 break-all">
              {link(done.hash) ? (
                <a href={link(done.hash)} target="_blank" rel="noreferrer" className="hover:underline">{short(done.hash)}</a>
              ) : (
                done.hash
              )}
            </p>
          )}
        </Box>
      )}
    </div>
  );
}
