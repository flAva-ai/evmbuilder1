"use client";

import { useMemo } from "react";
import { BookOpen } from "lucide-react";
import { useArtifacts, isCurrent } from "@/lib/evm/artifacts-store";
import { generateDocs, type AbiItem } from "@/lib/evm/docgen";
import { Busy, FilePreview, Note, Box, btnCls } from "./parts";

export function EvmDocs({ code, contractName }: { code: string; contractName: string }) {
  const art = useArtifacts();
  const ready = isCurrent(art, code, contractName);
  const docs = useMemo(() => generateDocs({ source: code, contractName, abi: ready && art.data ? (art.data.abi as unknown as AbiItem[]) : undefined }), [code, contractName, ready, art.data]);

  if (!docs) return <Note tone="warn" testid="docs-error">Couldn&apos;t read {contractName} to document it. Check the Code tab for syntax errors.</Note>;
  const s = docs.stats;
  return (
    <div className="space-y-4 max-w-3xl" data-testid="evm-docs">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
        A reference for <span className="font-mono text-[var(--text-primary)]">{contractName}</span> (functions, events, errors, who can call what) and a copy of your source with NatSpec comments added where there are none. Your own NatSpec is kept and used.
      </p>
      <Box>
        <div className="text-[12px] text-[var(--text-primary)]" data-testid="docs-stats">
          {s.functions} function{s.functions === 1 ? "" : "s"} · {s.events} event{s.events === 1 ? "" : "s"} · {s.errors} error{s.errors === 1 ? "" : "s"} · {s.documented} already documented · {s.added} comment block{s.added === 1 ? "" : "s"} added
        </div>
      </Box>
      <div className="flex items-center gap-2 flex-wrap">
        <button className={btnCls} onClick={() => void art.ensure(code, contractName)} disabled={art.status === "loading" || ready} data-testid="docs-compile">
          <BookOpen size={12} /> {ready ? "Inherited functions included" : "Include inherited functions (compiles)"}
        </button>
        {art.status === "loading" && <Busy>Compiling…</Busy>}
      </div>
      {art.status === "error" && <Note tone="error">{art.error}</Note>}
      <FilePreview files={[{ path: `docs/${contractName}.md`, content: docs.markdown }, { path: `contracts/${contractName}.documented.sol`, content: docs.annotatedSource }]} testid="docs-preview" />
      <Note>
        Where a function has no NatSpec, the text comes from its name (or says it isn&apos;t described yet, and the annotated source has a TODO). Read it before you publish. To use the annotated source, paste it into the Code tab&apos;s import.
      </Note>
    </div>
  );
}
