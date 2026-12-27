"use client";

import { useState } from "react";
import { Copy } from "lucide-react";
import { useFlowStore } from "@/lib/flow-store";
import { setToolsNotice, peekToolsWhere, takeToolsNotice } from "@/lib/evm/tools-notice";
import { Note, btnCls, primaryBtn } from "./parts";

const loadImporter = () => import("@/lib/solidity-import");

/** Shows generated Solidity and puts it on the canvas (replacing it after a confirmation), like the token launcher. */
export function PlaceOnCanvas({ code, title, testid, note, view }: { code: string; title: string; testid: string; note?: string; view: string }) {
  const nodeCount = useFlowStore((s) => s.nodes.length);
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState(() => (peekToolsWhere() === `launchers:${view}` ? takeToolsNotice() : ""));

  async function place() {
    if (nodeCount > 0 && !confirm) return setConfirm(true);
    const res = (await loadImporter()).importSolidity(code);
    if (!res.ok) return setMsg("Couldn't place the contract on the canvas.");
    useFlowStore.getState().importFlow({ nodes: res.nodes, edges: res.edges }, "replace");
    useFlowStore.getState().setFlowTitle(title);
    setConfirm(false);
    const m = "Placed on the canvas. Open the Deploy tab to compile and deploy it, or use the other tools here.";
    setToolsNotice(m, `launchers:${view}`);
    setMsg(m);
  }

  return (
    <div className="space-y-3">
      <pre className="text-[11px] font-mono text-[var(--text-secondary)] bg-[var(--bg-void)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 overflow-auto thin-scroll max-h-80" data-testid={`${testid}-code`}>{code}</pre>
      <div className="flex flex-wrap gap-2">
        <button className={primaryBtn} onClick={() => void place()} data-testid={`${testid}-canvas`}>
          {confirm ? `Confirm: replace ${nodeCount} node${nodeCount === 1 ? "" : "s"} on the canvas` : "Put on the canvas"}
        </button>
        <button className={btnCls} onClick={() => void navigator.clipboard.writeText(code).catch(() => {})}>
          <Copy size={12} /> Copy code
        </button>
      </div>
      {note && <p className="text-[11px] text-[var(--text-tertiary)]">{note}</p>}
      {msg && <Note tone="ok" testid={`${testid}-msg`}>{msg}</Note>}
    </div>
  );
}
