"use client";

import { useState } from "react";
import { getAddress, isAddress } from "viem";
import { Download, ExternalLink, ShieldCheck } from "lucide-react";
import { useInteractStore } from "@/lib/evm/interact-store";
import { OWNABLE_ABI, ownershipTx, readSafe, safeBatchJson, safeLinks, type SafeAction, type SafeInfo } from "@/lib/evm/safe";
import { getViemPublicClient, getViemWalletClient, resolveNetwork, useWalletStore } from "@/lib/wallet-store";
import { Box, Busy, Note, Row, btnCls, downloadText, inputCls, label } from "./parts";

const short = (a: string) => `${a.slice(0, 8)}…${a.slice(-6)}`;

/** Hands a contract over to a Safe multisig: checks the Safe, prepares the transaction file, optionally sends it from your wallet. */
export function EvmSafe() {
  const { address: wallet, network, chainId, customNetworks } = useWalletStore();
  const net = resolveNetwork(network, customNetworks);
  const deployed = useInteractStore();
  const [contract, setContract] = useState(deployed.address ?? "");
  const [safe, setSafe] = useState("");
  const [prefix, setPrefix] = useState("");
  const [action, setAction] = useState<SafeAction>("transferOwnership");
  const [info, setInfo] = useState<SafeInfo | null>(null);
  const [owner, setOwner] = useState<{ owner: string; pending: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [sent, setSent] = useState("");
  const [confirm, setConfirm] = useState(false);

  const fail = (e: unknown) => setErr(e instanceof Error ? (e.message.split("\n")[0] ?? "Something went wrong.") : "Something went wrong.");
  const needsSafe = action === "transferOwnership";
  const links = isAddress(safe) ? safeLinks(net.chain.id, safe, prefix) : null;

  async function check() {
    setErr("");
    setSent("");
    setInfo(null);
    setOwner(null);
    try {
      if (!isAddress(contract)) throw new Error("Enter the contract address (0x…).");
      if (needsSafe && !isAddress(safe)) throw new Error("Enter the Safe address (0x…).");
      setBusy("Reading the chain…");
      const pc = getViemPublicClient(network);
      const code = await pc.getCode({ address: getAddress(contract) });
      if (!code || code === "0x") throw new Error(`There is no contract at that address on ${net.label}.`);
      try {
        const [o, p] = await Promise.all([
          pc.readContract({ address: getAddress(contract), abi: OWNABLE_ABI, functionName: "owner" }) as Promise<string>,
          pc.readContract({ address: getAddress(contract), abi: OWNABLE_ABI, functionName: "pendingOwner" }).catch(() => "") as Promise<string>,
        ]);
        setOwner({ owner: o, pending: p && p !== "0x0000000000000000000000000000000000000000" ? p : "" });
      } catch {
        throw new Error("That contract has no owner() function, so there's no ownership to hand over. For role-based contracts, grant the role to the Safe from the Interact tab.");
      }
      if (needsSafe) setInfo(await readSafe(pc, safe));
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  }

  function build() {
    return ownershipTx(action, contract, safe);
  }

  function download() {
    setErr("");
    try {
      const tx = build();
      const json = safeBatchJson(net.chain.id, action === "transferOwnership" ? "Accept ownership handoff" : "Accept ownership", [tx], `${action} on ${short(contract)} (${net.label}). Prepared with Flava`);
      downloadText(`safe-${action}-${net.chain.id}.json`, JSON.stringify(json, null, 2));
    } catch (e) {
      fail(e);
    }
  }

  async function sendFromWallet() {
    setErr("");
    setSent("");
    try {
      if (!wallet) throw new Error("Connect your wallet first.");
      if (chainId !== net.chain.id) throw new Error(`Switch your wallet to ${net.label}.`);
      if (!info?.isSafe) throw new Error("Check the Safe first. Ownership is only sent to an address that answers like a Safe.");
      if (!owner || owner.owner.toLowerCase() !== wallet.toLowerCase()) throw new Error("Only the current owner can hand over ownership, and your connected wallet isn't it.");
      if (!confirm) throw new Error("Tick the box to confirm.");
      setBusy("Confirm in your wallet…");
      const hash = await getViemWalletClient(wallet as `0x${string}`, network).writeContract({ address: getAddress(contract), abi: OWNABLE_ABI, functionName: "transferOwnership", args: [getAddress(safe)] } as never);
      setBusy("Waiting for confirmation…");
      await getViemPublicClient(network).waitForTransactionReceipt({ hash });
      await check();
      setSent(hash);
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  }

  const iAmOwner = !!wallet && !!owner && owner.owner.toLowerCase() === wallet.toLowerCase();
  const twoStep = !!owner?.pending || false;

  return (
    <div className="space-y-4" data-testid="evm-safe">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        Put a contract under a <b>Safe multisig</b> so no single key can change it. Flava checks the Safe really exists on <b>{net.label}</b>, then either sends the ownership transfer from your wallet or gives you a file to import into the Safe app&apos;s Transaction Builder (use it to accept ownership, or to run any later admin call).
      </p>
      <div>
        <div className={label}>What to do</div>
        <div className="flex gap-1.5 flex-wrap">
          {([["transferOwnership", "Hand ownership to a Safe"], ["acceptOwnership", "Accept ownership as the Safe (two-step contracts)"]] as const).map(([id, text]) => (
            <button key={id} className={`${btnCls} ${action === id ? "!border-[var(--border-strong)] !text-[var(--text-primary)]" : ""}`} onClick={() => { setAction(id); setInfo(null); }} data-testid={`safe-action-${id}`}>{text}</button>
          ))}
        </div>
      </div>
      <div>
        <div className={label}>Contract address on {net.label}</div>
        <input className={inputCls} value={contract} onChange={(e) => setContract(e.target.value.trim())} placeholder="0x…" data-testid="safe-contract" />
      </div>
      <div>
        <div className={label}>Safe address{needsSafe ? "" : " (optional, only for the link)"}</div>
        <input className={inputCls} value={safe} onChange={(e) => setSafe(e.target.value.trim())} placeholder="0x…" data-testid="safe-address" />
      </div>
      <button className={btnCls} onClick={() => void check()} disabled={!!busy} data-testid="safe-check"><ShieldCheck size={12} /> Check</button>
      {busy && <Busy>{busy}</Busy>}

      {owner && (
        <Box testid="safe-owner">
          <Row k="Current owner"><span className="font-mono break-all">{owner.owner}</span>{iAmOwner && <span className="ml-2 text-[var(--accent-signal)]">your wallet</span>}</Row>
          {owner.pending && <Row k="Pending owner"><span className="font-mono break-all">{owner.pending}</span></Row>}
        </Box>
      )}
      {info && (info.isSafe ? (
        <Box testid="safe-info">
          <Row k="Safe">{info.version ? `version ${info.version}` : "found"}, {info.threshold} of {info.owners.length} signatures needed</Row>
          <Row k="Signers"><span className="font-mono break-all">{info.owners.map(short).join(", ")}</span></Row>
          {info.threshold === 1 && <Note tone="warn" testid="safe-threshold-warning">This Safe needs only one signature, so it is no safer than a single wallet.</Note>}
        </Box>
      ) : (
        <Note tone="error" testid="safe-not-safe">{info.note}</Note>
      ))}
      {action === "acceptOwnership" && owner && owner.pending && isAddress(safe) && owner.pending.toLowerCase() !== safe.toLowerCase() && (
        <Note tone="warn">The pending owner is not the Safe address you entered, so the Safe&apos;s acceptOwnership call would revert.</Note>
      )}
      {twoStep && action === "transferOwnership" && <Note tone="info">This contract already has a pending owner. For two-step contracts the Safe must then accept.</Note>}

      <div className="flex flex-wrap gap-2 items-center">
        <button className={btnCls} onClick={download} disabled={!contract || (needsSafe && !safe)} data-testid="safe-download"><Download size={12} /> Safe transaction file</button>
        {links && (
          <a className={btnCls} href={links.builder} target="_blank" rel="noreferrer" data-testid="safe-link"><ExternalLink size={12} /> Open Transaction Builder</a>
        )}
        {isAddress(safe) && !links && (
          <input className={`${inputCls} !w-44`} value={prefix} onChange={(e) => setPrefix(e.target.value.trim())} placeholder="Safe chain prefix, e.g. eth" data-testid="safe-prefix" />
        )}
      </div>

      {needsSafe && info?.isSafe && (
        <div className="space-y-2 border-t border-[var(--border-hairline)] pt-3">
          <label className="flex items-start gap-2 text-[11.5px] text-[var(--text-secondary)]">
            <input type="checkbox" className="mt-0.5" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} data-testid="safe-confirm" />
            I checked the signers above. After this, only the Safe can use the contract&apos;s owner functions, and I can&apos;t undo it.
          </label>
          <button className={btnCls} onClick={() => void sendFromWallet()} disabled={!!busy || !iAmOwner} data-testid="safe-send">Send transferOwnership from my wallet</button>
          {!iAmOwner && owner && <Note tone="info">Connect the wallet that owns the contract to send this directly. You can still use the transaction file.</Note>}
        </div>
      )}
      {sent && <Note tone="ok" testid="safe-sent">Ownership transferred ({short(sent)}).</Note>}
      {err && <Note tone="error" testid="safe-error">{err}</Note>}
      <p className="text-[10.5px] text-[var(--text-tertiary)]">Plain Ownable contracts change owner immediately; Ownable2Step contracts wait for the Safe to accept. A Safe has a different address on each chain unless created identically, so check it on this network.</p>
    </div>
  );
}
