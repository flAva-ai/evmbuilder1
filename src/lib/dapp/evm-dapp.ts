import type { AbiEntry } from "../evm/testgen";
import { GITIGNORE, GLOBALS_CSS, LAYOUT, NEXT_CONFIG, TSCONFIG, dappPackageName, type DappFile } from "./shared";

export interface EvmDappInput {
  contractName: string;
  abi: AbiEntry[];
  chain: { id: number; name: string; symbol: string; rpc: string; explorer?: string };
  /** Address to preload, if the contract is deployed. */
  address?: string;
}

const PAGE = `"use client";

import { useEffect, useMemo, useState } from "react";
import { createPublicClient, createWalletClient, custom, getAddress, http, isAddress, parseEther, type Abi, type Hex } from "viem";
import { abi, chain } from "@/lib/contract";

type Param = { name: string; type: string };
type Fn = { type: string; name?: string; inputs?: Param[]; stateMutability?: string };

const fns = (abi as unknown as Fn[]).filter((f) => f.type === "function");

function parse(type: string, raw: string): unknown {
  const v = raw.trim();
  if (type.startsWith("uint") || type.startsWith("int")) return BigInt(v || "0");
  if (type === "bool") return v === "true" || v === "1";
  if (type.endsWith("]") || type === "tuple" || type.startsWith("tuple")) return JSON.parse(v);
  return v;
}

function show(value: unknown): string {
  return JSON.stringify(value, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2) ?? "";
}

declare global {
  interface Window {
    ethereum?: { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> };
  }
}

function FunctionCard({ fn, address, account }: { fn: Fn; address: string; account: string }) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [value, setValue] = useState("");
  const [out, setOut] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const read = fn.stateMutability === "view" || fn.stateMutability === "pure";
  const inputs = fn.inputs ?? [];

  async function run() {
    setErr("");
    setOut("");
    setBusy(true);
    try {
      if (!isAddress(address)) throw new Error("Enter the contract address above first.");
      const args = inputs.map((i, n) => parse(i.type, vals[i.name || String(n)] ?? ""));
      const target = { address: getAddress(address), abi: abi as Abi, functionName: fn.name as string, args };
      if (read) {
        const pc = createPublicClient({ chain, transport: http() });
        setOut(show(await pc.readContract(target)));
      } else {
        if (!window.ethereum) throw new Error("Install a wallet such as MetaMask or Core.");
        if (!account) throw new Error("Connect your wallet first.");
        const wc = createWalletClient({ chain, transport: custom(window.ethereum) });
        const hash = await wc.writeContract({ ...target, account: account as Hex, ...(value ? { value: parseEther(value) } : {}) } as never);
        setOut("Sent " + hash + ". Waiting for it to confirm…");
        await createPublicClient({ chain, transport: http() }).waitForTransactionReceipt({ hash });
        setOut("Confirmed " + hash);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message.split("\\n")[0] : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h2>{fn.name}({inputs.map((i) => i.type).join(", ")})</h2>
      {inputs.map((i, n) => (
        <div key={n}>
          <label>{i.name || "arg" + n} ({i.type})</label>
          <input value={vals[i.name || String(n)] ?? ""} onChange={(e) => setVals({ ...vals, [i.name || String(n)]: e.target.value })} />
        </div>
      ))}
      {fn.stateMutability === "payable" && (
        <div>
          <label>Amount to send ({chain.nativeCurrency.symbol})</label>
          <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="0" />
        </div>
      )}
      <button className={read ? "" : "primary"} disabled={busy} onClick={run}>{read ? "Read" : "Send transaction"}</button>
      {out && <pre className="ok">{out}</pre>}
      {err && <pre className="err">{err}</pre>}
    </div>
  );
}

export default function Page() {
  const [address, setAddress] = useState(process.env.NEXT_PUBLIC_CONTRACT_ADDRESS ?? "");
  const [account, setAccount] = useState("");
  const [msg, setMsg] = useState("");
  const reads = useMemo(() => fns.filter((f) => f.stateMutability === "view" || f.stateMutability === "pure"), []);
  const writes = useMemo(() => fns.filter((f) => !(f.stateMutability === "view" || f.stateMutability === "pure")), []);

  useEffect(() => {
    if (!address && typeof window !== "undefined") setAddress(new URLSearchParams(window.location.search).get("address") ?? "");
  }, [address]);

  async function connect() {
    setMsg("");
    try {
      if (!window.ethereum) throw new Error("Install a wallet such as MetaMask or Core.");
      const accounts = (await window.ethereum.request({ method: "eth_requestAccounts" })) as string[];
      const hex = "0x" + chain.id.toString(16);
      try {
        await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
      } catch {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [{ chainId: hex, chainName: chain.name, nativeCurrency: chain.nativeCurrency, rpcUrls: chain.rpcUrls.default.http }],
        });
      }
      setAccount(accounts[0] ?? "");
    } catch (e) {
      setMsg(e instanceof Error ? e.message.split("\\n")[0] : "Couldn't connect.");
    }
  }

  return (
    <main>
      <h1>{process.env.NEXT_PUBLIC_APP_NAME ?? "Contract app"}</h1>
      <p className="muted">Network: {chain.name}</p>
      <div className="bar">
        <button className="primary" onClick={connect}>{account ? account.slice(0, 6) + "…" + account.slice(-4) : "Connect wallet"}</button>
        {msg && <span className="err">{msg}</span>}
      </div>
      <label>Contract address</label>
      <input value={address} onChange={(e) => setAddress(e.target.value.trim())} placeholder="0x…" />
      <h2 style={{ marginTop: 24 }}>Read</h2>
      {reads.map((f, n) => <FunctionCard key={"r" + n} fn={f} address={address} account={account} />)}
      <h2 style={{ marginTop: 24 }}>Write</h2>
      {writes.map((f, n) => <FunctionCard key={"w" + n} fn={f} address={address} account={account} />)}
    </main>
  );
}
`;

export function generateEvmDapp(i: EvmDappInput): DappFile[] {
  const name = dappPackageName(i.contractName);
  const chainLiteral = JSON.stringify(
    { id: i.chain.id, name: i.chain.name, nativeCurrency: { name: i.chain.symbol, symbol: i.chain.symbol, decimals: 18 }, rpcUrls: { default: { http: [i.chain.rpc] } }, ...(i.chain.explorer ? { blockExplorers: { default: { name: "Explorer", url: i.chain.explorer } } } : {}) },
    null,
    2,
  );
  return [
    {
      path: "package.json",
      content: JSON.stringify(
        {
          name,
          version: "0.1.0",
          private: true,
          scripts: { dev: "next dev", build: "next build", start: "next start" },
          dependencies: { next: "^15.0.0", react: "^19.0.0", "react-dom": "^19.0.0", viem: "^2.21.0" },
          devDependencies: { typescript: "^5.5.0", "@types/node": "^22.0.0", "@types/react": "^19.0.0", "@types/react-dom": "^19.0.0" },
        },
        null,
        2,
      ),
    },
    { path: "tsconfig.json", content: TSCONFIG },
    { path: "next.config.ts", content: NEXT_CONFIG },
    { path: ".gitignore", content: GITIGNORE },
    { path: ".env.example", content: `# Where your contract lives. You can also paste it into the page.\nNEXT_PUBLIC_CONTRACT_ADDRESS=${i.address ?? ""}\nNEXT_PUBLIC_APP_NAME=${i.contractName}\n` },
    { path: "app/layout.tsx", content: LAYOUT(i.contractName) },
    { path: "app/globals.css", content: GLOBALS_CSS },
    { path: "app/page.tsx", content: PAGE },
    {
      path: "lib/contract.ts",
      content: `import { defineChain } from "viem";\n\nexport const chain = defineChain(${chainLiteral});\n\nexport const abi = ${JSON.stringify(i.abi, null, 2)} as const;\n`,
    },
    {
      path: "README.md",
      content: `# ${i.contractName} app\n\nA small Next.js front end for \`${i.contractName}\` on ${i.chain.name}, generated by Flava. It lists every function of the contract: reads run straight away, writes ask your wallet to sign.\n\n\`\`\`bash\nnpm install\ncp .env.example .env.local   # set NEXT_PUBLIC_CONTRACT_ADDRESS\nnpm run dev\n\`\`\`\n\nDeploy it on Vercel like any Next.js app and add the same variables in its settings.\n`,
    },
  ];
}
