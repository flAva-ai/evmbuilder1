"use client";

import { useState } from "react";
import { Boxes, Braces, Bell, Cpu, Fingerprint, Plus, ShieldAlert, Terminal, Waypoints, X } from "lucide-react";
import type { NodeProps } from "reactflow";
import { NodeShell } from "./NodeShell";
import { CodeArea, DocsField, SelectField, TextField } from "./fields";
import { useFlowStore } from "@/lib/flow-store";
import { COMMON_TYPES } from "@/lib/solana/rust-types";
import { newAccountRow, solRowId } from "@/lib/solana/defaults";
import { useAccountSizes, useNodeIssues } from "./solana-context";
import type {
  SolAccountKind,
  SolAccountNodeData,
  SolCustomNodeData,
  SolErrorNodeData,
  SolEventNodeData,
  SolFieldRow,
  SolInstrAccountRow,
  SolInstructionNodeData,
  SolPdaNodeData,
  SolProgramNodeData,
  SolSeedKind,
  SolTypeNodeData,
} from "@/types/solana";

const inputCls =
  "nodrag min-w-0 text-[10.5px] bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded px-1.5 py-0.5 text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--border-strong)]";

function useUpdate<T>() {
  return useFlowStore((s) => s.updateNodeData<T>) as (id: string, data: Partial<T>) => void;
}

function SectionHeader({ label, onAdd }: { label: string; onAdd?: () => void }) {
  return (
    <div className="flex items-center justify-between mb-1">
      <span className="text-[9.5px] uppercase tracking-wide text-[var(--text-tertiary)]">{label}</span>
      {onAdd && (
        <button type="button" onClick={onAdd} className="nodrag flex items-center gap-0.5 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
          <Plus size={11} /> Add
        </button>
      )}
    </div>
  );
}

function RemoveButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="nodrag text-[var(--text-tertiary)] hover:text-[var(--accent-critical)] shrink-0">
      <X size={12} />
    </button>
  );
}

/** name + type (+ max length) rows. */
function FieldRows({
  id, label, rows, onChange, maxLen = false, typeListId,
}: {
  id: string; label: string; rows: SolFieldRow[]; onChange: (rows: SolFieldRow[]) => void; maxLen?: boolean; typeListId: string;
}) {
  const patch = (rid: string, p: Partial<SolFieldRow>) => onChange(rows.map((r) => (r.id === rid ? { ...r, ...p } : r)));
  return (
    <div className="mb-1.5">
      <SectionHeader label={label} onAdd={() => onChange([...rows, { id: solRowId(), name: "", type: "u64" }])} />
      <datalist id={typeListId}>{COMMON_TYPES.map((t) => <option key={t} value={t} />)}</datalist>
      {rows.length === 0 && <div className="text-[10px] text-[var(--text-tertiary)] italic">none</div>}
      <div className="space-y-1">
        {rows.map((r) => (
          <div key={r.id} className="flex items-center gap-1" data-row={`${id}:${r.id}`}>
            <input className={`${inputCls} flex-1`} value={r.name} placeholder="name" aria-label="Field name" onChange={(e) => patch(r.id, { name: e.target.value })} />
            <input className={`${inputCls} w-[84px] shrink-0 font-mono`} value={r.type} placeholder="type" list={typeListId} aria-label="Field type" onChange={(e) => patch(r.id, { type: e.target.value })} />
            {maxLen && (
              <input className={`${inputCls} w-[42px] shrink-0 font-mono`} value={r.maxLen ?? ""} placeholder="max" title="max_len for String / Vec fields (e.g. 32 or 4, 20)" aria-label="Max length" onChange={(e) => patch(r.id, { maxLen: e.target.value })} />
            )}
            <RemoveButton label="Remove field" onClick={() => onChange(rows.filter((x) => x.id !== r.id))} />
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------- Program ---------------- */

export function SolProgramNode({ id, data, selected }: NodeProps<SolProgramNodeData>) {
  const update = useUpdate<SolProgramNodeData>();
  const { errors, warnings } = useNodeIssues(id);
  return (
    <NodeShell kind="sol-program" icon={<Cpu size={13} />} eyebrow="Program" title={data.name || "Program"} hasInput={false} selected={selected} width={280} errors={errors} warnings={warnings}>
      <TextField label="Name (snake_case)" value={data.name} mono onChange={(v) => update(id, { name: v })} />
      <TextField label="Program ID" value={data.programId} mono onChange={(v) => update(id, { programId: v })} />
      <p className="text-[9.5px] leading-snug text-[var(--text-tertiary)] mb-1">
        Placeholder ID: run <span className="font-mono">anchor keys sync</span> after building to use your own.
      </p>
      <DocsField value={data.docs} onChange={(v) => update(id, { docs: v })} />
    </NodeShell>
  );
}

/* ---------------- Account / Type ---------------- */

export function SolAccountNode({ id, data, selected }: NodeProps<SolAccountNodeData>) {
  const update = useUpdate<SolAccountNodeData>();
  const { errors, warnings } = useNodeIssues(id);
  const size = useAccountSizes()[data.name];
  return (
    <NodeShell kind="sol-account" icon={<Boxes size={13} />} eyebrow="Account (on-chain data)" title={data.name || "Account"} selected={selected} width={290} errors={errors} warnings={warnings}>
      <TextField label="Name (PascalCase)" value={data.name} mono onChange={(v) => update(id, { name: v })} />
      <FieldRows id={id} label="Fields" rows={data.fields} maxLen typeListId={`sol-types-${id}`} onChange={(fields) => update(id, { fields })} />
      <div className="text-[10px] text-[var(--text-tertiary)] mb-1" data-testid="account-size">
        {size ? <>Size <span className="font-mono text-[var(--text-secondary)]">{size} bytes</span> (8 discriminator + fields)</> : "Size: fix the field types to see it"}
      </div>
      <p className="text-[9.5px] leading-snug text-[var(--text-tertiary)]">Connect a PDA node to derive this account&apos;s address.</p>
      <DocsField value={data.docs} onChange={(v) => update(id, { docs: v })} />
    </NodeShell>
  );
}

export function SolTypeNode({ id, data, selected }: NodeProps<SolTypeNodeData>) {
  const update = useUpdate<SolTypeNodeData>();
  const { errors, warnings } = useNodeIssues(id);
  return (
    <NodeShell kind="sol-type" icon={<Braces size={13} />} eyebrow="Data type" title={data.name || "Type"} hasOutput={false} selected={selected} width={270} errors={errors} warnings={warnings}>
      <TextField label="Name (PascalCase)" value={data.name} mono onChange={(v) => update(id, { name: v })} />
      <FieldRows id={id} label="Fields" rows={data.fields} maxLen typeListId={`sol-types-${id}`} onChange={(fields) => update(id, { fields })} />
      <DocsField value={data.docs} onChange={(v) => update(id, { docs: v })} />
    </NodeShell>
  );
}

/* ---------------- PDA ---------------- */

export function SolPdaNode({ id, data, selected }: NodeProps<SolPdaNodeData>) {
  const update = useUpdate<SolPdaNodeData>();
  const { errors, warnings } = useNodeIssues(id);
  const patch = (rid: string, p: Partial<SolPdaNodeData["seeds"][number]>) =>
    update(id, { seeds: data.seeds.map((s) => (s.id === rid ? { ...s, ...p } : s)) });
  return (
    <NodeShell kind="sol-pda" icon={<Fingerprint size={13} />} eyebrow="PDA seeds" title="Derived address" hasOutput={false} selected={selected} width={260} errors={errors} warnings={warnings}>
      <SectionHeader label="Seeds, in order" onAdd={() => update(id, { seeds: [...data.seeds, { id: solRowId(), kind: "account", value: "" }] })} />
      <div className="space-y-1 mb-1.5">
        {data.seeds.map((s) => (
          <div key={s.id} className="flex items-center gap-1">
            <select className={`${inputCls} w-[74px] shrink-0`} value={s.kind} aria-label="Seed kind" onChange={(e) => patch(s.id, { kind: e.target.value as SolSeedKind })}>
              <option value="const">text</option>
              <option value="account">account</option>
              <option value="arg">argument</option>
            </select>
            <input className={`${inputCls} flex-1 font-mono`} value={s.value} aria-label="Seed value" placeholder={s.kind === "const" ? "vault" : s.kind === "account" ? "authority" : "id"} onChange={(e) => patch(s.id, { value: e.target.value })} />
            <RemoveButton label="Remove seed" onClick={() => update(id, { seeds: data.seeds.filter((x) => x.id !== s.id) })} />
          </div>
        ))}
      </div>
      <p className="text-[9.5px] leading-snug text-[var(--text-tertiary)]">
        An <em>account</em> seed is another account in the instruction; an <em>argument</em> seed is one of its arguments.
      </p>
      <DocsField value={data.docs} onChange={(v) => update(id, { docs: v })} />
    </NodeShell>
  );
}

/* ---------------- Event / Error / Custom ---------------- */

export function SolEventNode({ id, data, selected }: NodeProps<SolEventNodeData>) {
  const update = useUpdate<SolEventNodeData>();
  const { errors, warnings } = useNodeIssues(id);
  return (
    <NodeShell kind="sol-event" icon={<Bell size={13} />} eyebrow="Event" title={data.name || "Event"} hasOutput={false} selected={selected} width={270} errors={errors} warnings={warnings}>
      <TextField label="Name (PascalCase)" value={data.name} mono onChange={(v) => update(id, { name: v })} />
      <FieldRows id={id} label="Fields" rows={data.fields} typeListId={`sol-types-${id}`} onChange={(fields) => update(id, { fields })} />
      <p className="text-[9.5px] leading-snug text-[var(--text-tertiary)]">
        Emit with <span className="font-mono">emit!({data.name || "Event"} {"{ … }"})</span>
      </p>
      <DocsField value={data.docs} onChange={(v) => update(id, { docs: v })} />
    </NodeShell>
  );
}

export function SolErrorNode({ id, data, selected }: NodeProps<SolErrorNodeData>) {
  const update = useUpdate<SolErrorNodeData>();
  const { errors, warnings } = useNodeIssues(id);
  const patch = (rid: string, p: Partial<SolErrorNodeData["variants"][number]>) =>
    update(id, { variants: data.variants.map((v) => (v.id === rid ? { ...v, ...p } : v)) });
  return (
    <NodeShell kind="sol-error" icon={<ShieldAlert size={13} />} eyebrow="Error codes" title={data.name || "Errors"} hasOutput={false} selected={selected} width={290} errors={errors} warnings={warnings}>
      <TextField label="Enum name" value={data.name} mono onChange={(v) => update(id, { name: v })} />
      <SectionHeader label="Variants" onAdd={() => update(id, { variants: [...data.variants, { id: solRowId(), name: "", msg: "" }] })} />
      <div className="space-y-1 mb-1.5">
        {data.variants.map((v) => (
          <div key={v.id} className="flex items-center gap-1">
            <input className={`${inputCls} w-[96px] shrink-0 font-mono`} value={v.name} placeholder="Name" aria-label="Variant name" onChange={(e) => patch(v.id, { name: e.target.value })} />
            <input className={`${inputCls} flex-1`} value={v.msg} placeholder="message" aria-label="Variant message" onChange={(e) => patch(v.id, { msg: e.target.value })} />
            <RemoveButton label="Remove variant" onClick={() => update(id, { variants: data.variants.filter((x) => x.id !== v.id) })} />
          </div>
        ))}
      </div>
      <DocsField value={data.docs} onChange={(v) => update(id, { docs: v })} />
    </NodeShell>
  );
}

export function SolCustomNode({ id, data, selected }: NodeProps<SolCustomNodeData>) {
  const update = useUpdate<SolCustomNodeData>();
  const { errors, warnings } = useNodeIssues(id);
  return (
    <NodeShell kind="sol-custom" icon={<Terminal size={13} />} eyebrow={data.scope === "module" ? "Custom Rust · in program" : "Custom Rust · file"} title={data.label || "Custom Rust"} hasOutput={false} selected={selected} width={330} errors={errors} warnings={warnings}>
      <SelectField label="Where it goes" value={data.scope} onChange={(v) => update(id, { scope: v as SolCustomNodeData["scope"] })} options={[{ value: "file", label: "After the program (structs, consts, impls)" }, { value: "module", label: "Inside the program module" }]} />
      <CodeArea label="Rust" value={data.code} rows={6} onChange={(v) => update(id, { code: v })} />
    </NodeShell>
  );
}

/* ---------------- Instruction ---------------- */

const KIND_LABEL: Record<SolAccountKind, string> = {
  signer: "Signer",
  account: "Account<T>",
  unchecked: "Unchecked",
  system_program: "System Program",
  token_program: "Token Program",
};

function AccountRowEditor({
  row, onChange, onRemove, rowNames, typeListId,
}: {
  row: SolInstrAccountRow; onChange: (p: Partial<SolInstrAccountRow>) => void; onRemove: () => void; rowNames: string[]; typeListId: string;
}) {
  const [open, setOpen] = useState(false);
  const isAccount = row.kind === "account";
  const chip = (on: boolean) =>
    `nodrag px-1.5 py-0.5 rounded text-[9.5px] border ${on ? "bg-[var(--accent-avax)]/15 border-[var(--accent-avax)]/50 text-[var(--text-primary)]" : "border-[var(--border-hairline)] text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"}`;
  return (
    <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-raised)]/40 p-1.5" data-account-row={row.name}>
      <div className="flex items-center gap-1">
        <input className={`${inputCls} flex-1 font-mono`} value={row.name} placeholder="name" aria-label="Account name" onChange={(e) => onChange({ name: e.target.value })} />
        <select className={`${inputCls} w-[96px] shrink-0`} value={row.kind} aria-label="Account kind" onChange={(e) => onChange({ kind: e.target.value as SolAccountKind })}>
          {(Object.keys(KIND_LABEL) as SolAccountKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
        <RemoveButton label="Remove account" onClick={onRemove} />
      </div>
      <div className="flex items-center gap-1 mt-1 flex-wrap">
        {isAccount && (
          <>
            <input className={`${inputCls} w-[84px] font-mono`} value={row.accountType} placeholder="Type" list={typeListId} aria-label="Account type" onChange={(e) => onChange({ accountType: e.target.value })} />
            <button type="button" className={chip(row.init)} aria-pressed={row.init} onClick={() => onChange({ init: !row.init })}>init</button>
          </>
        )}
        {(row.kind === "account" || row.kind === "signer" || row.kind === "unchecked") && (
          <button type="button" className={chip(row.mut || row.init)} aria-pressed={row.mut || row.init} onClick={() => onChange({ mut: !row.mut })}>mut</button>
        )}
        {(isAccount || row.kind === "unchecked") && (
          <button type="button" className={`${chip(open)} ml-auto`} onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? "less" : "more"}</button>
        )}
      </div>
      {open && (
        <div className="mt-1.5 space-y-1">
          {isAccount && row.init && (
            <>
              <label className="flex items-center gap-1 text-[9.5px] text-[var(--text-tertiary)]">payer
                <select className={`${inputCls} flex-1`} value={row.payer} aria-label="Payer" onChange={(e) => onChange({ payer: e.target.value })}>
                  <option value="">first signer (default)</option>
                  {rowNames.filter((n) => n && n !== row.name).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-1 text-[9.5px] text-[var(--text-tertiary)]">space
                <input className={`${inputCls} flex-1 font-mono`} value={row.space} placeholder={`8 + ${row.accountType || "T"}::INIT_SPACE`} aria-label="Space" onChange={(e) => onChange({ space: e.target.value })} />
              </label>
            </>
          )}
          {isAccount && (
            <>
              <label className="flex items-center gap-1 text-[9.5px] text-[var(--text-tertiary)]">has_one
                <input className={`${inputCls} flex-1 font-mono`} value={row.hasOne} placeholder="authority" aria-label="has_one" onChange={(e) => onChange({ hasOne: e.target.value })} />
              </label>
              <label className="flex items-center gap-1 text-[9.5px] text-[var(--text-tertiary)]">close to
                <select className={`${inputCls} flex-1`} value={row.close} aria-label="Close to" onChange={(e) => onChange({ close: e.target.value })}>
                  <option value="">don&apos;t close</option>
                  {rowNames.filter((n) => n && n !== row.name).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-1 text-[9.5px] text-[var(--text-tertiary)]">constraint
                <input className={`${inputCls} flex-1 font-mono`} value={row.constraint} placeholder="x.open @ MyError::Closed" aria-label="Constraint" onChange={(e) => onChange({ constraint: e.target.value })} />
              </label>
              <label className="flex items-center gap-1 text-[9.5px] text-[var(--text-tertiary)]">
                <input type="checkbox" className="nodrag" checked={row.skipPda} onChange={(e) => onChange({ skipPda: e.target.checked })} />
                skip the PDA seeds check for this account
              </label>
            </>
          )}
          {row.kind === "unchecked" && (
            <label className="flex items-center gap-1 text-[9.5px] text-[var(--text-tertiary)]">CHECK
              <input className={`${inputCls} flex-1`} value={row.check} placeholder="why this is safe" aria-label="Check note" onChange={(e) => onChange({ check: e.target.value })} />
            </label>
          )}
        </div>
      )}
    </div>
  );
}

export function SolInstructionNode({ id, data, selected }: NodeProps<SolInstructionNodeData>) {
  const update = useUpdate<SolInstructionNodeData>();
  const { errors, warnings } = useNodeIssues(id);
  const accountTypes = useFlowStore((s) =>
    s.nodes.filter((n) => n.type === "sol-account").map((n) => (n.data as unknown as SolAccountNodeData).name).join("|")
  ).split("|").filter(Boolean);
  const patchRow = (rid: string, p: Partial<SolInstrAccountRow>) =>
    update(id, { accounts: data.accounts.map((r) => (r.id === rid ? { ...r, ...p } : r)) });
  const rowNames = data.accounts.map((a) => a.name);
  return (
    <NodeShell kind="sol-instruction" icon={<Waypoints size={13} />} eyebrow="Instruction" title={data.name || "Instruction"} selected={selected} width={340} hasOutput={false} errors={errors} warnings={warnings}>
      <TextField label="Name (snake_case)" value={data.name} mono onChange={(v) => update(id, { name: v })} />
      <FieldRows id={id} label="Arguments" rows={data.args} typeListId={`sol-args-${id}`} onChange={(args) => update(id, { args })} />
      <div className="mb-1.5">
        <SectionHeader label="Accounts" onAdd={() => update(id, { accounts: [...data.accounts, newAccountRow({ name: "", kind: "account" })] })} />
        <datalist id={`sol-acct-types-${id}`}>{accountTypes.map((t) => <option key={t} value={t} />)}</datalist>
        {data.accounts.length === 0 && <div className="text-[10px] text-[var(--text-tertiary)] italic">none</div>}
        <div className="space-y-1.5">
          {data.accounts.map((r) => (
            <AccountRowEditor key={r.id} row={r} rowNames={rowNames} typeListId={`sol-acct-types-${id}`} onChange={(p) => patchRow(r.id, p)} onRemove={() => update(id, { accounts: data.accounts.filter((x) => x.id !== r.id) })} />
          ))}
        </div>
      </div>
      <CodeArea label="Handler body (Rust)" value={data.body} rows={5} placeholder={"let account = &mut ctx.accounts.my_account;"} onChange={(v) => update(id, { body: v })} />
      <DocsField value={data.docs} onChange={(v) => update(id, { docs: v })} />
    </NodeShell>
  );
}
