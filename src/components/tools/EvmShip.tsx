"use client";

import { useMemo } from "react";
import { Download } from "lucide-react";
import { useArtifacts, isCurrent } from "@/lib/evm/artifacts-store";
import { useInteractStore } from "@/lib/evm/interact-store";
import type { AbiEntry } from "@/lib/evm/testgen";
import { evmProjectFiles } from "@/lib/export-project";
import { generateEvmDapp } from "@/lib/dapp/evm-dapp";
import { zipFiles } from "@/lib/dapp/zip";
import { downloadBlob } from "@/lib/export-project";
import { EVM_CI, EVM_SLITHER, FRONTEND_CI } from "@/lib/github";
import { explorerUrl, resolveNetwork, useWalletStore } from "@/lib/wallet-store";
import { GithubExport } from "./GithubExport";
import { VercelDeploy } from "./VercelDeploy";
import { Busy, FilePreview, Note, btnCls, primaryBtn } from "./parts";

function useDappFiles(code: string, contractName: string) {
  const art = useArtifacts();
  const { network, customNetworks } = useWalletStore();
  const deployed = useInteractStore();
  const net = resolveNetwork(network, customNetworks);
  const ready = isCurrent(art, code, contractName);
  const files = useMemo(
    () =>
      ready && art.data
        ? generateEvmDapp({
            contractName,
            abi: art.data.abi as unknown as AbiEntry[],
            chain: { id: net.chain.id, name: net.label, symbol: net.chain.nativeCurrency.symbol, rpc: net.chain.rpcUrls.default.http[0], explorer: explorerUrl(net) ?? undefined },
            address: deployed.address && deployed.addressNetwork === net.key ? deployed.address : undefined,
          })
        : null,
    [ready, art.data, contractName, net, deployed.address, deployed.addressNetwork],
  );
  return { art, ready, files, net };
}

export function EvmDapp({ code, contractName }: { code: string; contractName: string }) {
  const { art, ready, files, net } = useDappFiles(code, contractName);
  return (
    <div className="space-y-4 max-w-3xl" data-testid="evm-dapp">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        A Next.js app for <span className="font-mono text-[var(--text-primary)]">{contractName}</span> on {net.label}: it lists every function, reads run at once and writes ask the visitor&apos;s wallet to sign. Deploy it on Vercel like any Next.js app.
      </p>
      <div className="flex items-center gap-2 flex-wrap">
        <button className={primaryBtn} disabled={art.status === "loading"} onClick={() => void art.ensure(code, contractName)} data-testid="dapp-generate">
          {ready ? "Regenerate" : "Generate the app"}
        </button>
        {art.status === "loading" && <Busy>Compiling…</Busy>}
      </div>
      {art.status === "error" && <Note tone="error">{art.error}</Note>}
      {files && (
        <div className="space-y-3" data-testid="dapp-result">
          <FilePreview files={files} />
          <Note>Set <span className="font-mono">NEXT_PUBLIC_CONTRACT_ADDRESS</span> to your deployed contract (the Deploy tab fills it in when you deployed on this network). It is built for {net.label}; change <span className="font-mono">lib/contract.ts</span> for another network.</Note>
          <button className={btnCls} data-testid="dapp-download" onClick={async () => downloadBlob(await zipFiles(files, `${contractName}-app`), `${contractName}-app.zip`)}>
            <Download size={12} /> Download the app
          </button>
          <VercelDeploy
            source={{
              defaultName: `${contractName}-app`.replace(/[^A-Za-z0-9]+/g, "-").toLowerCase().replace(/^-+|-+$/g, "").slice(0, 50) || "my-app",
              build: async () => {
                const addr = files.find((f) => f.path === ".env.example")?.content.match(/NEXT_PUBLIC_CONTRACT_ADDRESS=(0x[0-9a-fA-F]{40})/)?.[1];
                return { files, env: { NEXT_PUBLIC_APP_NAME: contractName, ...(addr ? { NEXT_PUBLIC_CONTRACT_ADDRESS: addr } : {}) } };
              },
            }}
          />
        </div>
      )}
    </div>
  );
}

export function EvmGithub({ code, contractName }: { code: string; contractName: string }) {
  const art = useArtifacts();
  return (
    <GithubExport
      source={{
        defaultRepo: contractName.replace(/[^A-Za-z0-9._-]+/g, "-").toLowerCase() || "my-contract",
        hasFrontend: true,
        ciLabel: "run the Hardhat tests on every push",
        build: async ({ frontend, ci }) => {
          const data = isCurrent(useArtifacts.getState(), code, contractName) ? useArtifacts.getState().data : await art.ensure(code, contractName);
          const cur = data ?? useArtifacts.getState().data;
          if (!cur) throw new Error(useArtifacts.getState().error ?? "Couldn't compile the contract.");
          const abi = cur.abi as unknown as AbiEntry[];
          const { network, customNetworks } = useWalletStore.getState();
          const net = resolveNetwork(network, customNetworks);
          const dep = useInteractStore.getState();
          const out = evmProjectFiles({ code, contractName, abi }).map((f) => ({ path: f.path, content: f.content }));
          if (frontend)
            for (const f of generateEvmDapp({ contractName, abi, chain: { id: net.chain.id, name: net.label, symbol: net.chain.nativeCurrency.symbol, rpc: net.chain.rpcUrls.default.http[0], explorer: explorerUrl(net) ?? undefined }, address: dep.address && dep.addressNetwork === net.key ? dep.address : undefined }))
              out.push({ path: `frontend/${f.path}`, content: f.content });
          if (ci) {
            out.push({ path: ".github/workflows/ci.yml", content: EVM_CI });
            out.push({ path: ".github/workflows/slither.yml", content: EVM_SLITHER });
            if (frontend) out.push({ path: ".github/workflows/frontend.yml", content: FRONTEND_CI });
          }
          return out;
        },
      }}
    />
  );
}

