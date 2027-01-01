"use client";

import { useCallback, useState } from "react";
import { ExternalLink, Image as ImageIcon, FlaskConical } from "lucide-react";
import { signTransactionsWithWallet } from "@/lib/solana-wallet";
import type { DeployCluster, SolSimulation } from "@/lib/solana/deploy";
import { nftProblems, type NftParams, type NftResult } from "@/lib/solana/nft";
import { SimResult } from "./SimResult";
import { PriorityFeePicker } from "./PriorityFeePicker";
import { useSolWallet } from "./useSolWallet";
import { Box, Busy, Note, Row, btnCls, inputCls, label, primaryBtn } from "../tools/parts";

type Cluster = "devnet" | "testnet" | "mainnet";
const loadWeb3 = () => import("@solana/web3.js");
const loadDeploy = () => import("@/lib/solana/deploy");
const loadNft = () => import("@/lib/solana/nft");
const explorer = (a: string, c: Cluster) => `https://explorer.solana.com/address/${a}${c === "mainnet" ? "" : `?cluster=${c}`}`;

export function SolanaNft() {
  const [cluster, setCluster] = useState<Cluster>("devnet");
  const [p, setP] = useState<NftParams>({ kind: "nft", name: "", symbol: "", uri: "", royaltyBps: 500, collectionMint: "", isMutable: true });
  const set = <K extends keyof NftParams>(k: K, v: NftParams[K]) => setP((x) => ({ ...x, [k]: v }));
  const { wallet, bar, connectError } = useSolWallet("nft", "Connect a wallet to create it.");
  const [confirm, setConfirm] = useState(false);
  const [priority, setPriority] = useState<number | null>(0);
  const onPriority = useCallback((m: number | null) => setPriority(m), []);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [done, setDone] = useState<NftResult | null>(null);
  const [sim, setSim] = useState<SolSimulation | "unavailable" | null>(null);
  const problems = nftProblems(p);
  const isColl = p.kind === "collection";

  async function run(dry: boolean) {
    setErr("");
    setDone(null);
    setSim(null);
    try {
      if (!wallet) throw new Error("Connect your wallet first.");
      if (problems.length) throw new Error(problems[0]);
      if (priority === null) throw new Error("Fix the priority fee, or set it to None.");
      if (!dry && cluster === "mainnet" && !confirm) throw new Error("Tick the box to confirm you are spending real SOL on mainnet.");
      const [web3, lib, nft] = await Promise.all([loadWeb3(), loadDeploy(), loadNft()]);
      const conn = lib.proxyConnection(cluster as DeployCluster);
      const me = new web3.PublicKey(wallet.address);
      if (dry) {
        setBusy("Simulating…");
        if (p.kind === "nft" && p.collectionMint.trim()) {
          const c = await nft.checkCollection(conn, new web3.PublicKey(p.collectionMint.trim()), me);
          if (!c.ok) throw new Error(c.reason);
        }
        setSim((await nft.simulateNft(conn, me, p)) ?? "unavailable");
      } else {
        setBusy("Confirm in your wallet…");
        setDone(await nft.createNft(conn, { publicKey: me, signAll: (txs) => signTransactionsWithWallet(wallet.w, txs) }, p, setBusy, priority ?? 0));
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message.split("\n")[0] : "Something went wrong.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-4 max-w-3xl" data-testid="sol-nft">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        Create a one-of-one NFT, or a collection to group NFTs under. These use Metaplex&apos;s Token Metadata program, so wallets and marketplaces show them. The image and description come from a JSON file you host (the metadata link); Flava doesn&apos;t host files.
      </p>
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <div className={label}>Network</div>
          <select className={inputCls + " w-full flex-none"} value={cluster} onChange={(e) => setCluster(e.target.value as Cluster)} data-testid="nft-cluster">
            <option value="devnet">Devnet</option>
            <option value="testnet">Testnet</option>
            <option value="mainnet">Mainnet (real funds)</option>
          </select>
        </div>
        <div>
          <div className={label}>What to create</div>
          <select className={inputCls + " w-full flex-none"} value={p.kind} onChange={(e) => set("kind", e.target.value as NftParams["kind"])} data-testid="nft-kind">
            <option value="nft">An NFT</option>
            <option value="collection">A collection</option>
          </select>
        </div>
        <div>
          <div className={label}>Name</div>
          <input className={inputCls + " w-full"} value={p.name} onChange={(e) => set("name", e.target.value)} data-testid="nft-name" />
        </div>
        <div>
          <div className={label}>Symbol (optional)</div>
          <input className={inputCls + " w-full"} value={p.symbol} onChange={(e) => set("symbol", e.target.value)} data-testid="nft-symbol" />
        </div>
        <div className="sm:col-span-2">
          <div className={label}>Metadata link (JSON with the image and description)</div>
          <input className={inputCls + " w-full"} value={p.uri} onChange={(e) => set("uri", e.target.value.trim())} placeholder="https://… or ipfs://…" data-testid="nft-uri" />
        </div>
        <div>
          <div className={label}>Royalty (%)</div>
          <input className={inputCls + " w-full"} value={p.royaltyBps / 100} onChange={(e) => set("royaltyBps", Math.round(Number(e.target.value) * 100))} inputMode="decimal" data-testid="nft-royalty" />
        </div>
        {!isColl && (
          <div>
            <div className={label}>Add to a collection (optional, its mint address)</div>
            <input className={inputCls + " w-full"} value={p.collectionMint} onChange={(e) => set("collectionMint", e.target.value.trim())} placeholder="Collection mint address" data-testid="nft-collection" />
          </div>
        )}
      </div>
      <label className="flex items-start gap-2 text-[12px] text-[var(--text-primary)]">
        <input type="checkbox" className="mt-0.5" checked={p.isMutable} onChange={(e) => set("isMutable", e.target.checked)} data-testid="nft-mutable" />
        <span>Allow changes later <span className="text-[var(--text-tertiary)]">(name, link and royalty can be edited by you; untick to lock them forever)</span></span>
      </label>
      {bar}
      {connectError && <Note tone="error">{connectError}</Note>}
      {cluster === "mainnet" && (
        <label className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
          <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} data-testid="nft-confirm" /> I understand this spends real SOL.
        </label>
      )}
      {problems.length > 0 && p.name !== "" && <Note tone="warn" testid="nft-problems">{problems.join(" ")}</Note>}
      <PriorityFeePicker cluster={cluster} onChange={onPriority} disabled={!!busy} />
      <Note>Costs about 0.015 SOL in rent and fees. You get the only copy in your wallet, and nobody (including you) can mint another of the same NFT. You are the sole creator at 100%, so royalties go to you; marketplaces decide whether to pay them.</Note>
      <div className="flex gap-2">
        <button className={primaryBtn} disabled={!!busy || problems.length > 0} onClick={() => void run(false)} data-testid="nft-create">
          <ImageIcon size={13} /> {isColl ? "Create collection" : "Create NFT"}
        </button>
        <button className={btnCls} disabled={!!busy || problems.length > 0} onClick={() => void run(true)} data-testid="nft-simulate">
          <FlaskConical size={12} /> Simulate
        </button>
      </div>
      {sim && <SimResult sim={sim} />}
      {busy && <Busy>{busy}</Busy>}
      {err && <Note tone="error" testid="nft-error">{err}</Note>}
      {done && (
        <Box testid="nft-done">
          <Note tone="ok">{isColl ? "Collection created." : done.verified ? "NFT created and added to the collection." : "NFT created."}</Note>
          <Row k="Mint address" testid="nft-mint">{done.mint}</Row>
          <Row k="Metadata account">{done.metadata}</Row>
          <a className="inline-flex items-center gap-1 text-[11.5px] text-[var(--text-secondary)] hover:underline mt-1" href={explorer(done.mint, cluster)} target="_blank" rel="noreferrer noopener">
            <ExternalLink size={11} /> View on Explorer
          </a>
          {isColl && <Note>Copy the mint address. Paste it into &quot;Add to a collection&quot; when you create NFTs.</Note>}
        </Box>
      )}
    </div>
  );
}
