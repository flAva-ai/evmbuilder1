"use client";

import { useMemo } from "react";
import { Download } from "lucide-react";
import type { AnchorResult } from "@/lib/solana/anchor-compiler";
import { anchorProjectFiles } from "@/lib/solana/anchor-project";
import { generateSolanaDapp } from "@/lib/dapp/solana-dapp";
import { zipFiles } from "@/lib/dapp/zip";
import { downloadBlob } from "@/lib/export-project";
import { FRONTEND_CI, SOLANA_CI } from "@/lib/github";
import { GithubExport } from "../tools/GithubExport";
import { FilePreview, Note, btnCls } from "../tools/parts";

export function SolanaDapp({ result }: { result: AnchorResult }) {
  const files = useMemo(() => (result.idl ? generateSolanaDapp({ programName: result.programName, idl: result.idl }) : null), [result]);
  if (!files) return <Note tone="warn" testid="sol-dapp-blocked">Fix the errors on the canvas first. The app is generated from the program&apos;s IDL.</Note>;
  return (
    <div className="space-y-4 max-w-3xl" data-testid="sol-dapp">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        A Next.js app for <span className="font-mono text-[var(--text-primary)]">{result.programName}</span>: one card per instruction, your wallet signs, and accounts Anchor can derive are filled in. Deploy it on Vercel like any Next.js app.
      </p>
      <FilePreview files={files} testid="sol-dapp-files" />
      <Note>The program must be deployed at the address in <span className="font-mono">lib/idl.json</span>. Set <span className="font-mono">NEXT_PUBLIC_SOLANA_CLUSTER</span> and, for busy apps, <span className="font-mono">NEXT_PUBLIC_SOLANA_RPC</span> to your own RPC address.</Note>
      <button className={btnCls} data-testid="sol-dapp-download" onClick={async () => downloadBlob(await zipFiles(files, `${result.programName}-app`), `${result.programName}-app.zip`)}>
        <Download size={12} /> Download the app
      </button>
    </div>
  );
}

export function SolanaGithub({ result }: { result: AnchorResult }) {
  return (
    <GithubExport
      source={{
        defaultRepo: result.programName.replace(/_/g, "-"),
        hasFrontend: !!result.idl,
        ciLabel: "build and run `anchor test` on every push",
        build: async ({ frontend, ci }) => {
          const out = anchorProjectFiles(result).map((f) => ({ path: f.path, content: f.content }));
          if (frontend && result.idl) for (const f of generateSolanaDapp({ programName: result.programName, idl: result.idl })) out.push({ path: `frontend/${f.path}`, content: f.content });
          if (ci) {
            out.push({ path: ".github/workflows/ci.yml", content: SOLANA_CI });
            if (frontend && result.idl) out.push({ path: ".github/workflows/frontend.yml", content: FRONTEND_CI });
          }
          return out;
        },
      }}
    />
  );
}
