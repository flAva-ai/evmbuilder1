"use client";

import { useChainsVersion } from "@/lib/site-store";
import { useEffect, useRef, useState } from "react";
import { ExternalLink, ShieldCheck } from "lucide-react";
import { CHAINS, enabledChains } from "@/lib/chains";
import { guardedFetch } from "@/lib/api-client";
import { useInteractStore } from "@/lib/evm/interact-store";
import { Box, Busy, Note, btnCls, inputCls, label, primaryBtn } from "./parts";

type Provider = "etherscan" | "snowtrace" | "sourcify" | "custom";
type State = { kind: "idle" } | { kind: "submitting" } | { kind: "pending"; message: string } | { kind: "verified"; message: string } | { kind: "failed"; message: string };

const selectCls = inputCls + " flex-none";

export function EvmVerify({ code, contractName }: { code: string; contractName: string }) {
  useChainsVersion();
  const deployed = useInteractStore();
  const initial = CHAINS.find((c) => c.key === deployed.addressNetwork) ?? CHAINS[0];
  const [chainKey, setChainKey] = useState(initial.key);
  const [otherId, setOtherId] = useState("");
  const [provider, setProvider] = useState<Provider>(initial.family === "avalanche" ? "snowtrace" : "etherscan");
  const [apiUrl, setApiUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [address, setAddress] = useState(deployed.address ?? "");
  const [args, setArgs] = useState(deployed.ctorArgs);
  const [state, setState] = useState<State>({ kind: "idle" });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const chain = CHAINS.find((c) => c.key === chainKey);
  const chainId = chain ? chain.chain.id : Number(otherId);
  const target = { provider, chainId, apiKey, apiUrl: provider === "custom" ? apiUrl : undefined };
  const needsKey = provider !== "snowtrace" && provider !== "sourcify";
  const valid = /^0x[0-9a-fA-F]{40}$/.test(address.trim()) && Number.isInteger(chainId) && chainId > 0 && (!needsKey || apiKey.trim() !== "") && (provider !== "custom" || apiUrl.trim() !== "");

  const pickChain = (k: string) => {
    setChainKey(k);
    const c = CHAINS.find((x) => x.key === k);
    if (c) setProvider(c.family === "avalanche" ? "snowtrace" : "etherscan");
    else setProvider("custom");
  };

  async function run() {
    setState({ kind: "submitting" });
    try {
      const res = await guardedFetch("/api/verify-contract", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...target, address: address.trim(), code, contractName, constructorArgs: args.trim() }),
      });
      const j = (await res.json().catch(() => ({}))) as { guid?: string; alreadyVerified?: boolean; error?: string };
      if (!res.ok) throw new Error(j.error ?? "Verification failed.");
      if (j.alreadyVerified) return setState({ kind: "verified", message: "This contract is already verified." });
      if (!j.guid) throw new Error("The explorer didn't return a verification id.");
      setState({ kind: "pending", message: "Submitted. Waiting for the explorer…" });
      for (let i = 0; i < 40 && alive.current; i++) {
        await new Promise((r) => setTimeout(r, i === 0 ? 1500 : 3500));
        if (!alive.current) return;
        const sres = await guardedFetch("/api/verify-contract/status", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...target, guid: j.guid }) });
        const sj = (await sres.json().catch(() => ({}))) as { state?: string; message?: string; error?: string };
        if (!sres.ok) throw new Error(sj.error ?? "Couldn't check the result.");
        if (sj.state === "verified") return setState({ kind: "verified", message: sj.message ?? "Verified." });
        if (sj.state === "failed") return setState({ kind: "failed", message: sj.message ?? "Verification failed." });
        setState({ kind: "pending", message: sj.message ?? "Pending…" });
      }
      if (alive.current) setState({ kind: "failed", message: "The explorer is taking a long time. Check the contract page in a few minutes." });
    } catch (e) {
      if (alive.current) setState({ kind: "failed", message: e instanceof Error ? e.message : "Verification failed." });
    }
  }

  const busy = state.kind === "submitting" || state.kind === "pending";
  const link = chain && address ? `${chain.explorer}/address/${address.trim()}#code` : null;

  return (
    <div className="space-y-4 max-w-3xl" data-testid="evm-verify">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        Publish the source of <span className="font-mono text-[var(--text-primary)]">{contractName}</span> on the block explorer so anyone can read it and use its functions there. It is compiled here with the same settings Flava deploys with (solc 0.8.36, optimizer 200 runs, cancun), so it must be the code you deployed from this page.
      </p>
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <div className={label}>Network</div>
          <select className={selectCls + " w-full"} value={chainKey} onChange={(e) => pickChain(e.target.value)} data-testid="verify-chain">
            {enabledChains().map((c) => (
              <option key={c.key} value={c.key}>{c.label}</option>
            ))}
            <option value="other">Other network…</option>
          </select>
        </div>
        {!chain && (
          <div>
            <div className={label}>Chain ID</div>
            <input className={inputCls + " w-full"} value={otherId} onChange={(e) => setOtherId(e.target.value)} inputMode="numeric" data-testid="verify-chainid" />
          </div>
        )}
        <div>
          <div className={label}>Explorer</div>
          <select className={selectCls + " w-full"} value={provider} onChange={(e) => setProvider(e.target.value as Provider)} data-testid="verify-provider">
            <option value="etherscan">Etherscan family (one API key)</option>
            <option value="snowtrace">Snowtrace (no key)</option>
            <option value="sourcify">Sourcify (free, no key, any chain)</option>
            <option value="custom">Custom (Etherscan-style API)</option>
          </select>
        </div>
        {provider === "custom" && (
          <div className="sm:col-span-2">
            <div className={label}>Explorer API address</div>
            <input className={inputCls + " w-full"} value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} placeholder="https://explorer.example.com/api" data-testid="verify-apiurl" />
          </div>
        )}
        {needsKey && (
          <div className="sm:col-span-2">
            <div className={label}>Explorer API key</div>
            <input className={inputCls + " w-full"} type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="Your own key" data-testid="verify-key" />
            <p className="text-[11px] text-[var(--text-tertiary)] mt-1">Used for this request only. It is never saved, logged or stored in your account.</p>
          </div>
        )}
        <div className="sm:col-span-2">
          <div className={label}>Contract address</div>
          <input className={inputCls + " w-full"} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="0x…" data-testid="verify-address" />
        </div>
        {provider === "sourcify" && (
          <p className="sm:col-span-2 text-[11px] text-[var(--text-tertiary)]" data-testid="verify-sourcify-note">
            Sourcify is an open, free source registry that many explorers and wallets read from. It works out the constructor arguments from the deployment itself, so the box below isn&apos;t used. View the result at repo.sourcify.dev.
          </p>
        )}
        <div className="sm:col-span-2">
          <div className={label}>Constructor arguments (ABI-encoded hex, empty if none)</div>
          <input className={inputCls + " w-full"} value={args} onChange={(e) => setArgs(e.target.value)} data-testid="verify-args" />
          {deployed.address && deployed.address.toLowerCase() === address.trim().toLowerCase() && <p className="text-[11px] text-[var(--text-tertiary)] mt-1">Filled in from the deployment you just made.</p>}
        </div>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <button className={primaryBtn} disabled={!valid || busy} onClick={() => void run()} data-testid="verify-run">
          <ShieldCheck size={13} /> Verify on explorer
        </button>
        {busy && <Busy>{state.kind === "pending" ? state.message : "Submitting…"}</Busy>}
      </div>
      {state.kind === "verified" && (
        <Box testid="verify-ok">
          <Note tone="ok">{state.message}</Note>
          {link && (
            <a href={link} target="_blank" rel="noreferrer" className={btnCls + " mt-2 w-fit"}>
              <ExternalLink size={12} /> View on the explorer
            </a>
          )}
        </Box>
      )}
      {state.kind === "failed" && <Note tone="error" testid="verify-error">{state.message}</Note>}
    </div>
  );
}
