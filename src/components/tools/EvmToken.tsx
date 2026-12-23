"use client";

import { useMemo, useState } from "react";
import { Copy } from "lucide-react";
import { useFlowStore } from "@/lib/flow-store";
import { setToolsNotice, takeToolsNotice } from "@/lib/evm/tools-notice";
import { DEFAULT_TOKEN, generateToken, tokenProblems, type TokenOptions } from "@/lib/evm/token-gen";
import { Note, btnCls, inputCls, label, primaryBtn } from "./parts";

const loadImporter = () => import("@/lib/solidity-import");

const Check = ({ id, text, hint, value, onChange }: { id: string; text: string; hint: string; value: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex items-start gap-2 text-[12px] text-[var(--text-primary)] cursor-pointer">
    <input type="checkbox" className="mt-0.5" checked={value} onChange={(e) => onChange(e.target.checked)} data-testid={`tok-${id}`} />
    <span>
      {text} <span className="text-[var(--text-tertiary)]">{hint}</span>
    </span>
  </label>
);

export function EvmToken() {
  const [o, setO] = useState<TokenOptions>(DEFAULT_TOKEN);
  const set = <K extends keyof TokenOptions>(k: K, v: TokenOptions[K]) => setO((p) => ({ ...p, [k]: v }));
  const problems = useMemo(() => tokenProblems(o), [o]);
  const code = useMemo(() => (problems.length ? "" : generateToken(o)), [o, problems]);
  const nodeCount = useFlowStore((s) => s.nodes.length);
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState(() => takeToolsNotice());

  async function toCanvas() {
    if (nodeCount > 0 && !confirm) return setConfirm(true);
    const mod = await loadImporter();
    const res = mod.importSolidity(code);
    if (!res.ok) return setMsg("Couldn't place the token on the canvas.");
    useFlowStore.getState().importFlow({ nodes: res.nodes, edges: res.edges }, "replace");
    useFlowStore.getState().setFlowTitle(o.name);
    setConfirm(false);
    const m = "Placed on the canvas. Open the Deploy tab to compile and deploy it, or use the other tools here.";
    setToolsNotice(m);
    setMsg(m);
  }

  return (
    <div className="space-y-4 max-w-3xl" data-testid="evm-token">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">Create a standard ERC-20 token with OpenZeppelin, choose its features, then put it on the canvas to compile, test, deploy and verify like any other contract.</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <div className={label}>Name</div>
          <input className={inputCls + " w-full"} value={o.name} onChange={(e) => set("name", e.target.value)} data-testid="tok-name" />
        </div>
        <div>
          <div className={label}>Symbol</div>
          <input className={inputCls + " w-full"} value={o.symbol} onChange={(e) => set("symbol", e.target.value)} data-testid="tok-symbol" />
        </div>
        <div>
          <div className={label}>Initial supply (whole tokens)</div>
          <input className={inputCls + " w-full"} value={o.initialSupply} onChange={(e) => set("initialSupply", e.target.value.trim())} inputMode="numeric" data-testid="tok-supply" />
        </div>
        <div>
          <div className={label}>Decimals</div>
          <input className={inputCls + " w-full"} value={o.decimals} onChange={(e) => set("decimals", Number(e.target.value))} inputMode="numeric" data-testid="tok-decimals" />
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-2">
        <Check id="mintable" text="Mintable" hint="the owner can create more" value={o.mintable} onChange={(v) => set("mintable", v)} />
        <Check id="burnable" text="Burnable" hint="holders can destroy their tokens" value={o.burnable} onChange={(v) => set("burnable", v)} />
        <Check id="pausable" text="Pausable" hint="the owner can freeze all transfers" value={o.pausable} onChange={(v) => set("pausable", v)} />
        <Check id="permit" text="Permit" hint="gasless approvals (EIP-2612)" value={o.permit} onChange={(v) => set("permit", v)} />
      </div>
      <div>
        <div className={label}>Maximum supply (optional)</div>
        <input className={inputCls + " w-full sm:w-64"} value={o.cap} onChange={(e) => set("cap", e.target.value.trim())} placeholder="No cap" inputMode="numeric" data-testid="tok-cap" />
      </div>
      {problems.length > 0 ? (
        <Note tone="warn" testid="tok-problems">{problems.join(" ")}</Note>
      ) : (
        <>
          <pre className="text-[11px] font-mono text-[var(--text-secondary)] bg-[var(--bg-void)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 overflow-auto thin-scroll max-h-80" data-testid="tok-code">{code}</pre>
          <div className="flex flex-wrap gap-2">
            <button className={primaryBtn} onClick={() => void toCanvas()} data-testid="tok-canvas">
              {confirm ? `Confirm: replace ${nodeCount} node${nodeCount === 1 ? "" : "s"} on the canvas` : "Put on the canvas"}
            </button>
            <button className={btnCls} onClick={() => void navigator.clipboard.writeText(code).catch(() => {})}>
              <Copy size={12} /> Copy code
            </button>
          </div>
          <p className="text-[11px] text-[var(--text-tertiary)]">The constructor takes the owner address; it receives the initial supply and, if mintable or pausable, controls the token.</p>
        </>
      )}
      {msg && <Note tone="ok" testid="tok-msg">{msg}</Note>}
    </div>
  );
}
