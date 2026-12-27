"use client";

import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { DEFAULT_AIRDROP, DEFAULT_NFT, DEFAULT_VESTING, airdropProblems, generateAirdrop, generateNft, generateVesting, nftProblems, vestingArgs, vestingProblems, type AirdropOptions, type NftOptions, type VestingOptions } from "@/lib/evm/launch-gen";
import { buildAirdropTree, parseAirdropCsv } from "@/lib/evm/merkle";
import { downloadText } from "./parts";
import { peekToolsWhere } from "@/lib/evm/tools-notice";
import { PlaceOnCanvas } from "./PlaceOnCanvas";
import { Box, Note, Row, btnCls, inputCls, label } from "./parts";

type Kind = "nft" | "vesting" | "airdrop";

const Check = ({ id, text, hint, value, onChange }: { id: string; text: string; hint: string; value: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex items-start gap-2 text-[12px] text-[var(--text-primary)] cursor-pointer">
    <input type="checkbox" className="mt-0.5" checked={value} onChange={(e) => onChange(e.target.checked)} data-testid={id} />
    <span>{text} <span className="text-[var(--text-tertiary)]">{hint}</span></span>
  </label>
);
const Field = ({ text, id, value, onChange, placeholder }: { text: string; id: string; value: string; onChange: (v: string) => void; placeholder?: string }) => (
  <div>
    <div className={label}>{text}</div>
    <input className={inputCls + " w-full"} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} data-testid={id} />
  </div>
);

function Nft() {
  const [o, setO] = useState<NftOptions>(DEFAULT_NFT);
  const set = <K extends keyof NftOptions>(k: K, v: NftOptions[K]) => setO((p) => ({ ...p, [k]: v }));
  const problems = useMemo(() => nftProblems(o), [o]);
  const code = useMemo(() => (problems.length ? "" : generateNft(o)), [o, problems]);
  return (
    <div className="space-y-4" data-testid="launch-nft">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">An ERC-721 collection with a fixed supply, a mint price, an optional wallet limit and ERC-2981 royalties. The sale starts closed; you open it with <span className="font-mono">setSaleOpen(true)</span> once the images and metadata are live.</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field text="Collection name" id="nft-name" value={o.name} onChange={(v) => set("name", v)} />
        <Field text="Symbol" id="nft-symbol" value={o.symbol} onChange={(v) => set("symbol", v)} />
        <Field text="Maximum supply" id="nft-supply" value={o.maxSupply} onChange={(v) => set("maxSupply", v.trim())} />
        <Field text="Mint price (native coin, 0 for free)" id="nft-price" value={o.mintPrice} onChange={(v) => set("mintPrice", v.trim())} />
        <Field text="Max per wallet (0 for no limit)" id="nft-wallet" value={o.maxPerWallet} onChange={(v) => set("maxPerWallet", v.trim())} />
        <Field text="Royalty (basis points, 500 = 5%)" id="nft-royalty" value={o.royaltyBps} onChange={(v) => set("royaltyBps", v.trim())} />
      </div>
      <Field text="Base URI (where the metadata lives; token 7 loads base + 7)" id="nft-uri" value={o.baseUri} onChange={(v) => set("baseUri", v)} placeholder="ipfs://…/" />
      <div className="grid sm:grid-cols-2 gap-2">
        <Check id="nft-burnable" text="Burnable" hint="holders can destroy their tokens" value={o.burnable} onChange={(v) => set("burnable", v)} />
        <Check id="nft-enumerable" text="Enumerable" hint="list a wallet's tokens on-chain (more gas)" value={o.enumerable} onChange={(v) => set("enumerable", v)} />
      </div>
      {problems.length ? <Note tone="warn" testid="nft-problems">{problems.join(" ")}</Note> : <PlaceOnCanvas code={code} title={o.name} testid="nft" view="nft" note="The constructor takes the owner address. Royalties go to the owner until you change them with setDefaultRoyalty. Marketplaces honour royalties voluntarily." />}
    </div>
  );
}

function Vesting() {
  const [o, setO] = useState<VestingOptions>(DEFAULT_VESTING);
  const [start, setStart] = useState(() => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));
  const [months, setMonths] = useState("24");
  const [cliff, setCliff] = useState("6");
  const problems = vestingProblems(o);
  const code = useMemo(() => (problems.length ? "" : generateVesting(o)), [o, problems.length]);
  const args = vestingArgs(start, Number(months), o.cliff ? Number(cliff) : 0);
  const bad = !args || !(Number(months) > 0) || (o.cliff && Number(cliff) > Number(months)) || Number(cliff) < 0;
  return (
    <div className="space-y-4" data-testid="launch-vesting">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">A vesting wallet: send it native coin or any ERC-20, and the beneficiary can take the vested part over time. Anyone can trigger a release; the funds always go to the beneficiary. Use one per person or team.</p>
      <Field text="Contract name" id="vest-name" value={o.name} onChange={(v) => setO({ ...o, name: v })} />
      <Check id="vest-cliff" text="Cliff" hint="nothing unlocks until the cliff passes" value={o.cliff} onChange={(v) => setO({ ...o, cliff: v })} />
      <div className="rounded-lg border border-[var(--border-hairline)] p-3 space-y-3">
        <div className={label}>Schedule helper (months are 30 days)</div>
        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <div className={label}>Start date</div>
            <input type="date" className={inputCls + " w-full"} value={start} onChange={(e) => setStart(e.target.value)} data-testid="vest-start" />
          </div>
          <Field text="Total months" id="vest-months" value={months} onChange={setMonths} />
          {o.cliff && <Field text="Cliff months" id="vest-cliffmonths" value={cliff} onChange={setCliff} />}
        </div>
        {bad || !args ? <Note tone="warn" testid="vest-bad">Check the dates: the cliff can&apos;t be longer than the whole schedule.</Note> : (
          <Box testid="vest-args">
            <Row k="startTimestamp"><span className="font-mono" data-testid="vest-arg-start">{args.startTimestamp}</span></Row>
            <Row k="durationSeconds"><span className="font-mono" data-testid="vest-arg-duration">{args.durationSeconds}</span></Row>
            {o.cliff && <Row k="cliffSeconds"><span className="font-mono" data-testid="vest-arg-cliff">{args.cliffSeconds}</span></Row>}
          </Box>
        )}
        <p className="text-[10.5px] text-[var(--text-tertiary)]">Enter these in the Deploy tab&apos;s constructor fields, with the beneficiary&apos;s address first. Then send the funds to the deployed contract.</p>
      </div>
      {problems.length ? <Note tone="warn">{problems.join(" ")}</Note> : <PlaceOnCanvas code={code} title={o.name} testid="vest" view="vesting" />}
    </div>
  );
}

function Airdrop() {
  const [o, setO] = useState<AirdropOptions>(DEFAULT_AIRDROP);
  const [csv, setCsv] = useState("");
  const [decimals, setDecimals] = useState("18");
  const problems = airdropProblems(o);
  const code = useMemo(() => (problems.length ? "" : generateAirdrop(o)), [o, problems.length]);
  const built = useMemo(() => {
    const d = Number(decimals);
    if (!csv.trim() || !Number.isInteger(d) || d < 0 || d > 18) return null;
    const { rows, problems: p } = parseAirdropCsv(csv, d);
    return { problems: p, tree: rows.length ? buildAirdropTree(rows) : null };
  }, [csv, decimals]);
  return (
    <div className="space-y-4" data-testid="launch-airdrop">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">Pay tokens to a list of addresses without paying gas for each one. The contract stores one Merkle root; each person claims their own amount with a proof you give them. Cheap for you, and nobody can claim more than their line.</p>
      <Field text="Contract name" id="drop-name" value={o.name} onChange={(v) => setO({ ...o, name: v })} />
      <Check id="drop-sweep" text="Owner can sweep leftovers" hint="after the claim deadline, unclaimed tokens return to you" value={o.sweepable} onChange={(v) => setO({ ...o, sweepable: v })} />
      <div className="space-y-2">
        <div className={label}>Recipients (one line each: address,amount in whole tokens)</div>
        <textarea className={inputCls + " w-full h-32"} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={"0xabc…,100\n0xdef…,25.5"} data-testid="drop-csv" />
        <div className="w-40"><Field text="Token decimals" id="drop-decimals" value={decimals} onChange={setDecimals} /></div>
      </div>
      {built?.problems.length ? <Note tone="warn" testid="drop-problems">{built.problems.slice(0, 6).join(" ")}{built.problems.length > 6 ? ` And ${built.problems.length - 6} more.` : ""}</Note> : null}
      {built?.tree && (
        <Box testid="drop-tree">
          <Row k="Recipients"><span data-testid="drop-count">{built.tree.count}</span></Row>
          <Row k="Total to fund (raw units)"><span className="font-mono break-all" data-testid="drop-total">{built.tree.total.toString()}</span></Row>
          <Row k="Merkle root"><span className="font-mono break-all" data-testid="drop-root">{built.tree.root}</span></Row>
          <div className="pt-2">
            <button className={btnCls} onClick={() => downloadText("airdrop-claims.json", JSON.stringify({ merkleRoot: built.tree!.root, total: built.tree!.total.toString(), claims: built.tree!.claims }, null, 2))} data-testid="drop-download"><Download size={12} /> Download claims and proofs</button>
          </div>
        </Box>
      )}
      <p className="text-[10.5px] text-[var(--text-tertiary)]">Deploy with: the token address, the Merkle root above, a claim deadline (unix seconds) and the owner. Then transfer the total to the airdrop contract. Each person calls <span className="font-mono">claim(address, amount, proof)</span> using their entry in the downloaded file.</p>
      {problems.length ? <Note tone="warn">{problems.join(" ")}</Note> : <PlaceOnCanvas code={code} title={o.name} testid="drop" view="airdrop" />}
    </div>
  );
}

const KINDS: { id: Kind; text: string }[] = [
  { id: "nft", text: "NFT collection" },
  { id: "vesting", text: "Vesting" },
  { id: "airdrop", text: "Airdrop" },
];

export function EvmLaunchers() {
  const [kind, setKind] = useState<Kind>(() => { const v = peekToolsWhere().split(":")[1]; return v === "vesting" || v === "airdrop" ? v : "nft"; });
  return (
    <div className="space-y-4 max-w-3xl" data-testid="evm-launchers">
      <div className="flex gap-1.5">
        {KINDS.map((k) => (
          <button key={k.id} className={`${btnCls} ${kind === k.id ? "!border-[var(--border-strong)] !text-[var(--text-primary)]" : ""}`} onClick={() => setKind(k.id)} data-testid={`launch-kind-${k.id}`}>{k.text}</button>
        ))}
      </div>
      {kind === "nft" && <Nft />}
      {kind === "vesting" && <Vesting />}
      {kind === "airdrop" && <Airdrop />}
    </div>
  );
}
