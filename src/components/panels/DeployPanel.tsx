"use client";

import { useMemo, useState } from "react";
import { encodeAbiParameters } from "viem";
import {
  Hammer,
  Loader2,
  Rocket,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Wallet,
  Copy,
  Check,
  Download,
} from "lucide-react";
import {
  useWalletStore,
  resolveNetwork,
  explorerUrl,
  getViemWalletClient,
  getViemPublicClient,
} from "@/lib/wallet-store";
import { NetworkPicker } from "./NetworkPicker";
import { SecurityNotice } from "@/components/lint/SecurityNotice";
import { simulateDeploy, type DeploySim } from "@/lib/evm/simulate";
import { lintSolidity } from "@/lib/lint/solidity-lint";
import type { AbiItem, CompileResponse } from "@/types/flow";
import { guardedFetch } from "@/lib/api-client";
import { trackDeploy } from "@/lib/analytics";
import { recordDeployment } from "@/lib/deployments";
import { useInteractStore } from "@/lib/evm/interact-store";
import { parseArgValue } from "@/lib/evm/args";

interface DeployPanelProps {
  code: string;
  onReviewSecurity?: () => void;
  contractName: string;
  disabled: boolean;
}

type Stage = "idle" | "compiling" | "compiled" | "deploying" | "confirming" | "done";

/** A link when the network has an explorer, plain text when it doesn't (some L1s have none). */
function Linkish({ href, className = "", children }: { href?: string; className?: string; children: React.ReactNode }) {
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className={className}>
      {children}
    </a>
  ) : (
    <span className={className.replace("hover:underline", "")}>{children}</span>
  );
}

export function DeployPanel({ code, contractName, disabled, onReviewSecurity }: DeployPanelProps) {
  const lintReport = useMemo(() => lintSolidity(code), [code]);
  const { address, chainId, connect, switchNetwork, network, customNetworks } = useWalletStore();
  const net = resolveNetwork(network, customNetworks);
  const onNetwork = chainId === net.chain.id;
  const explorer = explorerUrl(net);
  const [confirmMainnet, setConfirmMainnet] = useState(false);
  const [abiCopied, setAbiCopied] = useState(false);
  const [sim, setSim] = useState<DeploySim | null>(null);
  const [warnedKey, setWarnedKey] = useState<string | null>(null);

  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState<string | null>(null);
  const [compiled, setCompiled] = useState<CompileResponse | null>(null);
  const [argValues, setArgValues] = useState<Record<string, string>>({});
  const [payableValue, setPayableValue] = useState("0");
  const [txHash, setTxHash] = useState<string | null>(null);
  const [contractAddress, setContractAddress] = useState<string | null>(null);

  const constructorAbi = useMemo<AbiItem | undefined>(
    () => compiled?.abi.find((item) => item.type === "constructor"),
    [compiled]
  );
  const isPayableConstructor = constructorAbi?.stateMutability === "payable";

  async function handleCompile() {
    setStage("compiling");
    setError(null);
    setCompiled(null);
    setTxHash(null);
    setContractAddress(null);
    try {
      const res = await guardedFetch("/api/compile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, contractName }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.details ? data.details.join("\n") : data.error ?? "Compilation failed"
        );
      }
      setCompiled(data);
      // The Interact tab uses this ABI, and the address once it's deployed.
      useInteractStore.getState().setCompiled(data.abi as never, contractName);
      setStage("compiled");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Compilation failed");
      setStage("idle");
    }
  }

  function deployArgs() {
    return (constructorAbi?.inputs ?? []).map((input) => parseArgValue(input.type, argValues[input.name] ?? ""));
  }

  async function handleSimulate() {
    if (!compiled || !address) return;
    setError(null);
    setSim(null);
    try {
      const r = await simulateDeploy(getViemPublicClient(network), {
        account: address as `0x${string}`,
        abi: compiled.abi as never,
        bytecode: compiled.bytecode as `0x${string}`,
        args: deployArgs(),
        value: isPayableConstructor ? BigInt(payableValue || "0") : undefined,
        symbol: net.chain.nativeCurrency.symbol,
      });
      setSim(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't simulate the deployment");
    }
  }

  async function handleDeploy() {
    if (!compiled || !address) return;
    setError(null);
    setStage("deploying");
    try {
      const args = deployArgs();

      // Pre-flight: a constructor that reverts is caught before the wallet prompt. A second click on the same inputs deploys anyway.
      const key = JSON.stringify([argValues, payableValue, network]);
      if (warnedKey !== key) {
        const r = await simulateDeploy(getViemPublicClient(network), {
          account: address as `0x${string}`,
          abi: compiled.abi as never,
          bytecode: compiled.bytecode as `0x${string}`,
          args,
          value: isPayableConstructor ? BigInt(payableValue || "0") : undefined,
          symbol: net.chain.nativeCurrency.symbol,
        });
        if (!r.ok) {
          setWarnedKey(key);
          setError(`Simulation says this deployment would fail: ${r.error} Click Deploy again to send it anyway.`);
          setStage("compiled");
          return;
        }
      }
      setWarnedKey(null);

      const walletClient = getViemWalletClient(address, network);
      const hash = await walletClient.deployContract({
        abi: compiled.abi as never,
        bytecode: compiled.bytecode,
        args,
        value: isPayableConstructor ? BigInt(payableValue || "0") : undefined,
      });
      setTxHash(hash);
      setStage("confirming");

      const publicClient = getViemPublicClient(network);
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.contractAddress) {
        setContractAddress(receipt.contractAddress);
        let ctorHex = "";
        try {
          ctorHex = args.length ? encodeAbiParameters((constructorAbi?.inputs ?? []) as never, args as never).slice(2) : "";
        } catch {
          ctorHex = "";
        }
        useInteractStore.getState().setDeployed(receipt.contractAddress, network, ctorHex);
      }
      setStage("done");
      setConfirmMainnet(false);
      trackDeploy({ family: "evm", network: net.custom ? "custom-l1" : network, ok: !!receipt.contractAddress && receipt.status === "success", ref: receipt.contractAddress ?? hash, label: contractName });
      if (receipt.contractAddress && receipt.status === "success") {
        recordDeployment({
          family: "evm",
          network: net.custom ? "custom" : network,
          networkLabel: net.label,
          ...(net.custom ? { rpcUrl: net.chain.rpcUrls.default.http[0] } : {}),
          chainId: net.chain.id,
          address: receipt.contractAddress,
          name: contractName,
          txHash: hash,
          abi: compiled.abi as unknown[],
        });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Deployment failed or was rejected";
      // A wallet rejection is the user changing their mind, not a failed deployment.
      if (!/reject|denied|cancel/i.test(msg)) trackDeploy({ family: "evm", network: net.custom ? "custom-l1" : network, ok: false, label: contractName });
      setError(msg);
      setStage("compiled");
    }
  }

  const abiJson = compiled ? JSON.stringify(compiled.abi, null, 2) : "";
  const mainnetReady = !net.mainnet || confirmMainnet;
  const canDeploy =
    compiled && address && onNetwork && mainnetReady && stage !== "deploying" && stage !== "confirming";

  async function copyAbi() {
    try {
      await navigator.clipboard.writeText(abiJson);
      setAbiCopied(true);
      setTimeout(() => setAbiCopied(false), 1500);
    } catch {
      /* clipboard unavailable — the download button still works */
    }
  }
  function downloadAbi() {
    const blob = new Blob([abiJson], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${contractName}.abi.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="max-w-xl space-y-4" data-tour="deploy-panel">
      <SecurityNotice report={lintReport} onReview={onReviewSecurity} />
      {/* network */}
      <div>
        <div className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)] mb-1.5">Network</div>
        <NetworkPicker
          disabled={stage === "deploying" || stage === "confirming"}
          onChange={() => {
            setConfirmMainnet(false);
            setTxHash(null);
            setContractAddress(null);
            setError(null);
            if (stage === "done") setStage("compiled");
          }}
        />
        {net.mainnet && (
          <p className="mt-1.5 text-[11px] text-[var(--accent-warn)] leading-snug">
            {net.custom ? `${net.label} is marked as holding real funds.` : `${net.label} uses real ${net.chain.nativeCurrency.symbol}.`} A deployed
            contract can&apos;t be changed. Test on a testnet or a test L1 first and have the contract audited before
            deploying anything that holds value.
          </p>
        )}
      </div>

      {/* wallet / network gate */}
      {!address && (
        <div className="flex items-center gap-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 py-3">
          <Wallet size={15} className="text-[var(--text-tertiary)] shrink-0" />
          <p className="text-[12px] text-[var(--text-secondary)] flex-1">
            Connect a wallet to deploy to {net.label}.
          </p>
          <button
            onClick={connect}
            className="text-[11.5px] font-medium px-2.5 py-1.5 rounded-md bg-[var(--accent-avax)] text-white hover:bg-[var(--accent-avax)]/85 transition-colors shrink-0"
          >
            Connect
          </button>
        </div>
      )}
      {address && !onNetwork && (
        <div className="flex items-center gap-2.5 rounded-lg border border-[var(--accent-warn)]/40 bg-[var(--accent-warn)]/10 px-3.5 py-3">
          <AlertTriangle size={15} className="text-[var(--accent-warn)] shrink-0" />
          <p className="text-[12px] text-[var(--text-secondary)] flex-1">
            Wrong network — switch your wallet to {net.label}.
          </p>
          <button
            onClick={() => switchNetwork(network)}
            className="text-[11.5px] font-medium px-2.5 py-1.5 rounded-md bg-[var(--accent-warn)] text-[var(--bg-void)] hover:opacity-85 transition-colors shrink-0"
          >
            Switch
          </button>
        </div>
      )}

      {/* step 1: compile */}
      <div>
        <div className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)] mb-1.5">
          1. Compile
        </div>
        <button
          onClick={handleCompile}
          disabled={disabled || stage === "compiling"}
          className="flex items-center gap-1.5 text-[11.5px] font-medium px-3 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors"
        >
          {stage === "compiling" ? (
            <Loader2 size={12} className="animate-spin" />
          ) : (
            <Hammer size={12} />
          )}
          {stage === "compiling" ? "Compiling…" : "Compile with solc"}
        </button>
        {compiled && (
          <div className="mt-1.5 flex items-center gap-1 text-[11px] text-[var(--accent-signal)]">
            <CheckCircle2 size={11} />
            Compiled — {compiled.abi.length} ABI entries
          </div>
        )}
        {compiled && (
          <details className="mt-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)]">
            <summary className="cursor-pointer select-none px-3 py-2 text-[11.5px] text-[var(--text-secondary)] flex items-center gap-2">
              <span className="font-medium text-[var(--text-primary)]">ABI</span>
              <span className="text-[var(--text-tertiary)]">{compiled.abi.length} entries — what apps and scripts use to talk to the contract</span>
            </summary>
            <div className="px-3 pb-3">
              <div className="flex gap-1.5 mb-2">
                <button
                  onClick={copyAbi}
                  className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2.5 py-1 rounded-md border border-[var(--border-hairline)] hover:border-[var(--border-strong)]"
                >
                  {abiCopied ? <Check size={11} /> : <Copy size={11} />}
                  {abiCopied ? "Copied" : "Copy ABI"}
                </button>
                <button
                  onClick={downloadAbi}
                  className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2.5 py-1 rounded-md border border-[var(--border-hairline)] hover:border-[var(--border-strong)]"
                >
                  <Download size={11} />
                  Download .json
                </button>
              </div>
              <pre className="max-h-64 overflow-auto thin-scroll text-[10.5px] leading-relaxed font-mono text-[var(--text-secondary)] bg-[var(--bg-void)] border border-[var(--border-hairline)] rounded-md p-2.5">
                {abiJson}
              </pre>
            </div>
          </details>
        )}
        {compiled && compiled.warnings.length > 0 && (
          <div className="mt-1 text-[10.5px] text-[var(--text-tertiary)] leading-snug">
            {compiled.warnings.length} compiler warning{compiled.warnings.length === 1 ? "" : "s"} (non-blocking)
          </div>
        )}
      </div>

      {/* step 2: constructor args */}
      {compiled && (constructorAbi?.inputs?.length || isPayableConstructor) && (
        <div>
          <div className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)] mb-1.5">
            2. Constructor arguments
          </div>
          <div className="space-y-1.5">
            {constructorAbi?.inputs?.map((input) => (
              <div key={input.name} className="flex items-center gap-2">
                <label className="text-[11px] font-mono text-[var(--text-tertiary)] w-28 shrink-0 truncate">
                  {input.name}
                  <span className="text-[var(--text-tertiary)]/60"> {input.type}</span>
                </label>
                <input
                  className="flex-1 text-[11.5px] font-mono bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md px-2 py-1 text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]"
                  value={argValues[input.name] ?? ""}
                  placeholder={input.type}
                  onChange={(e) =>
                    setArgValues((prev) => ({ ...prev, [input.name]: e.target.value }))
                  }
                />
              </div>
            ))}
            {isPayableConstructor && (
              <div className="flex items-center gap-2">
                <label className="text-[11px] font-mono text-[var(--text-tertiary)] w-28 shrink-0">
                  value ({net.chain.nativeCurrency.symbol})
                </label>
                <input
                  className="flex-1 text-[11.5px] font-mono bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md px-2 py-1 text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]"
                  value={payableValue}
                  placeholder="0"
                  onChange={(e) => setPayableValue(e.target.value)}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* step 3: deploy */}
      {compiled && (
        <div>
          <div className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)] mb-1.5">
            3. Deploy
          </div>
          {net.mainnet && (
            <label className="flex items-start gap-2 mb-2 text-[11.5px] text-[var(--text-secondary)] cursor-pointer leading-snug">
              <input
                type="checkbox"
                checked={confirmMainnet}
                onChange={(e) => setConfirmMainnet(e.target.checked)}
                className="mt-0.5 accent-[var(--accent-avax)]"
              />
              I understand this deploys to {net.label}, costs real {net.chain.nativeCurrency.symbol} and can&apos;t be undone.
            </label>
          )}
          <button
            onClick={() => void handleSimulate()}
            disabled={!canDeploy}
            data-testid="deploy-simulate"
            title="Runs the constructor against the chain without sending anything"
            className="mr-2 inline-flex items-center gap-1.5 text-[11.5px] font-medium px-3 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors"
          >
            Simulate
          </button>
          <button
            onClick={handleDeploy}
            data-testid="deploy-send"
            disabled={!canDeploy}
            className="flex items-center gap-1.5 text-[11.5px] font-medium px-3 py-1.5 rounded-md bg-[var(--accent-link)] text-white hover:opacity-90 disabled:opacity-40 transition-colors"
          >
            {stage === "deploying" || stage === "confirming" ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <Rocket size={12} />
            )}
            {stage === "deploying"
              ? "Confirm in wallet…"
              : stage === "confirming"
              ? "Waiting for confirmation…"
              : `Deploy to ${net.short}`}
          </button>
        </div>
      )}

      {sim && (
        <p className={`text-[11.5px] whitespace-pre-wrap ${sim.ok ? "text-[var(--accent-signal)]" : "text-[var(--accent-critical)]"}`} data-testid="deploy-sim-result">
          {sim.ok ? `Simulation succeeded. Nothing was sent. Estimated gas ${sim.gas?.toString()}${sim.feeText ? ` (${sim.feeText})` : ""}.` : `Simulation says this would fail: ${sim.error}`}
        </p>
      )}

      {error && (
        <p className="text-[11.5px] text-[var(--accent-critical)] whitespace-pre-wrap" data-testid="deploy-error">{error}</p>
      )}

      {txHash && (
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 py-3 space-y-2">
          <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-secondary)]">
            <span className="text-[var(--text-tertiary)] shrink-0">Tx:</span>
            <Linkish
              href={explorer ? `${explorer}/tx/${txHash}` : undefined}
              className="font-mono text-[var(--accent-link)] hover:underline truncate flex items-center gap-1"
            >
              {txHash}
              {explorer && <ExternalLink size={10} className="shrink-0" />}
            </Linkish>
          </div>
          {contractAddress && (
            <div className="flex items-center gap-1.5 text-[11.5px]">
              <CheckCircle2 size={13} className="text-[var(--accent-signal)] shrink-0" />
              <span className="text-[var(--text-tertiary)] shrink-0">Deployed at:</span>
              <Linkish
                href={explorer ? `${explorer}/address/${contractAddress}` : undefined}
                className="font-mono text-[var(--accent-signal)] hover:underline truncate flex items-center gap-1"
              >
                {contractAddress}
                {explorer && <ExternalLink size={10} className="shrink-0" />}
              </Linkish>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
