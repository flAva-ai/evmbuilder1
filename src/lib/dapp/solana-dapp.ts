import type { AnchorIdl } from "../solana/anchor-compiler";
import { GITIGNORE, GLOBALS_CSS, LAYOUT, NEXT_CONFIG, TSCONFIG, dappPackageName, type DappFile } from "./shared";

export interface SolanaDappInput {
  programName: string;
  idl: AnchorIdl;
}

const PAGE = `"use client";

import { useMemo, useState } from "react";
import * as anchor from "@coral-xyz/anchor";
import { Connection, PublicKey, clusterApiUrl, type Transaction } from "@solana/web3.js";
import idlJson from "@/lib/idl.json";

type IdlType = string | { option: IdlType } | { vec: IdlType } | { array: [IdlType, number] } | { defined: { name: string } };
interface IdlAccountItem { name: string; signer?: boolean; writable?: boolean; address?: string; pda?: unknown }
interface IdlIx { name: string; args: { name: string; type: IdlType }[]; accounts: IdlAccountItem[] }

const idl = idlJson as unknown as anchor.Idl;
const instructions = idlJson.instructions as unknown as IdlIx[];
const camel = (s: string) => s.replace(/_([a-z0-9])/g, (_m, c: string) => c.toUpperCase());

const cluster = process.env.NEXT_PUBLIC_SOLANA_CLUSTER || "devnet";
const rpc = process.env.NEXT_PUBLIC_SOLANA_RPC || clusterApiUrl(cluster as "devnet" | "testnet" | "mainnet-beta");

interface Phantom {
  publicKey: PublicKey | null;
  connect: () => Promise<{ publicKey: PublicKey }>;
  signTransaction: <T extends Transaction>(tx: T) => Promise<T>;
  signAllTransactions: <T extends Transaction>(txs: T[]) => Promise<T[]>;
}
declare global {
  interface Window { solana?: Phantom }
}

function parseArg(type: IdlType, raw: string): unknown {
  const v = raw.trim();
  if (typeof type === "string") {
    if (type === "bool") return v === "true" || v === "1";
    if (type === "string") return raw;
    if (type === "pubkey") return new PublicKey(v);
    if (type === "bytes") return Buffer.from(v.replace(/^0x/, ""), "hex");
    if (/^[ui](64|128|256)$/.test(type)) return new anchor.BN(v || "0");
    return Number(v || "0");
  }
  if ("option" in type) return v === "" ? null : parseArg(type.option, raw);
  return JSON.parse(v);
}

function InstructionCard({ ix, wallet, program }: { ix: IdlIx; wallet: PublicKey | null; program: anchor.Program | null }) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [accts, setAccts] = useState<Record<string, string>>({});
  const [out, setOut] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const manual = ix.accounts.filter((a) => !a.signer && !a.pda && !a.address);

  async function run() {
    setErr("");
    setOut("");
    setBusy(true);
    try {
      if (!program || !wallet) throw new Error("Connect your wallet first.");
      const args = ix.args.map((a) => parseArg(a.type, vals[a.name] ?? ""));
      const accounts: Record<string, PublicKey> = {};
      for (const a of ix.accounts) {
        if (a.signer) accounts[camel(a.name)] = wallet;
        else if (!a.pda && !a.address) {
          if (!accts[a.name]) throw new Error("Enter the " + a.name + " address.");
          accounts[camel(a.name)] = new PublicKey(accts[a.name].trim());
        }
      }
      const methods = program.methods as unknown as Record<string, (...a: unknown[]) => { accountsPartial: (x: unknown) => { rpc: () => Promise<string> } }>;
      const sig = await methods[camel(ix.name)](...args).accountsPartial(accounts).rpc();
      setOut("Confirmed " + sig);
    } catch (e) {
      setErr(e instanceof Error ? e.message.split("\\n")[0] : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h2>{ix.name}({ix.args.map((a) => a.name).join(", ")})</h2>
      {ix.args.map((a) => (
        <div key={a.name}>
          <label>{a.name} ({typeof a.type === "string" ? a.type : JSON.stringify(a.type)})</label>
          <input value={vals[a.name] ?? ""} onChange={(e) => setVals({ ...vals, [a.name]: e.target.value })} />
        </div>
      ))}
      {manual.map((a) => (
        <div key={a.name}>
          <label>{a.name} account address</label>
          <input value={accts[a.name] ?? ""} onChange={(e) => setAccts({ ...accts, [a.name]: e.target.value })} />
        </div>
      ))}
      <button className="primary" disabled={busy} onClick={run}>Send transaction</button>
      {out && <pre className="ok">{out}</pre>}
      {err && <pre className="err">{err}</pre>}
    </div>
  );
}

export default function Page() {
  const [wallet, setWallet] = useState<PublicKey | null>(null);
  const [msg, setMsg] = useState("");
  const program = useMemo(() => {
    if (!wallet || !window.solana) return null;
    const w = window.solana;
    const provider = new anchor.AnchorProvider(new Connection(rpc, "confirmed"), { publicKey: wallet, signTransaction: w.signTransaction.bind(w), signAllTransactions: w.signAllTransactions.bind(w) } as anchor.Wallet, { commitment: "confirmed" });
    return new anchor.Program(idl, provider);
  }, [wallet]);

  async function connect() {
    setMsg("");
    try {
      if (!window.solana) throw new Error("Install a Solana wallet such as Phantom, Solflare or Backpack.");
      const r = await window.solana.connect();
      setWallet(r.publicKey);
    } catch (e) {
      setMsg(e instanceof Error ? e.message.split("\\n")[0] : "Couldn't connect.");
    }
  }

  return (
    <main>
      <h1>{process.env.NEXT_PUBLIC_APP_NAME || idl.metadata.name}</h1>
      <p className="muted">Program {idl.address} on {cluster}</p>
      <div className="bar">
        <button className="primary" onClick={connect}>{wallet ? wallet.toBase58().slice(0, 4) + "…" + wallet.toBase58().slice(-4) : "Connect wallet"}</button>
        {msg && <span className="err">{msg}</span>}
      </div>
      {instructions.map((ix) => <InstructionCard key={ix.name} ix={ix} wallet={wallet} program={program} />)}
    </main>
  );
}
`;

export function generateSolanaDapp(i: SolanaDappInput): DappFile[] {
  return [
    {
      path: "package.json",
      content: JSON.stringify(
        {
          name: dappPackageName(i.programName),
          version: "0.1.0",
          private: true,
          scripts: { dev: "next dev", build: "next build", start: "next start" },
          dependencies: { next: "^15.0.0", react: "^19.0.0", "react-dom": "^19.0.0", "@coral-xyz/anchor": "^0.31.1", "@solana/web3.js": "^1.98.0", buffer: "^6.0.3" },
          devDependencies: { typescript: "^5.5.0", "@types/node": "^22.0.0", "@types/react": "^19.0.0", "@types/react-dom": "^19.0.0" },
        },
        null,
        2,
      ),
    },
    { path: "tsconfig.json", content: TSCONFIG },
    { path: "next.config.ts", content: NEXT_CONFIG },
    { path: ".gitignore", content: GITIGNORE },
    { path: ".env.example", content: `# devnet, testnet or mainnet-beta\nNEXT_PUBLIC_SOLANA_CLUSTER=devnet\n# Optional: your own RPC address (Helius, QuickNode…)\nNEXT_PUBLIC_SOLANA_RPC=\nNEXT_PUBLIC_APP_NAME=${i.programName}\n` },
    { path: "app/layout.tsx", content: LAYOUT(i.programName) },
    { path: "app/globals.css", content: GLOBALS_CSS },
    { path: "app/page.tsx", content: PAGE },
    { path: "lib/idl.json", content: JSON.stringify(i.idl, null, 2) },
    {
      path: "README.md",
      content: `# ${i.programName} app\n\nA small Next.js front end for the \`${i.programName}\` program, generated by Flava from its IDL. It lists every instruction; accounts that Anchor can derive are filled in for you, and your wallet signs.\n\n\`\`\`bash\nnpm install\ncp .env.example .env.local\nnpm run dev\n\`\`\`\n\nThe program must be deployed at the address in \`lib/idl.json\`. Deploy this app on Vercel like any Next.js app.\n`,
    },
  ];
}
