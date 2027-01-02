"use client";
import { memo } from "react";
import { Server } from "lucide-react";
import type { NodeProps } from "reactflow";
import { NodeShell } from "./NodeShell";
import { TextField, CodeArea, Collapsible } from "./fields";
import { useNode } from "./use-node";
import { HTTP_METHODS, type ApiNodeData, type HttpMethod } from "@/types/frontend";

export const ApiNode = memo(function ApiNode({ id, data, selected }: NodeProps) {
  const d = data as unknown as ApiNodeData;
  const { update } = useNode<ApiNodeData>(id);
  const route = d.route.trim().replace(/^\/+|\/+$/g, "");
  const toggle = (m: HttpMethod) =>
    update({ methods: HTTP_METHODS.filter((x) => (x === m ? !d.methods.includes(m) : d.methods.includes(x))) });
  return (
    <NodeShell id={id} kind="api" icon={<Server size={13} />} eyebrow="API route" title={`/api/${route}`}
      subtitle={`app/api/${route ? route + "/" : ""}route.ts`} selected={selected} hasInput={false}>
      <TextField label="Route under /api" value={d.route} onChange={(v) => update({ route: v })} placeholder="users/[id]" mono testId="api-route" />
      <div className="mb-1.5">
        <span className="block text-[9.5px] uppercase tracking-wide text-[var(--text-tertiary)] mb-0.5">Methods</span>
        <div className="flex flex-wrap gap-1">
          {HTTP_METHODS.map((m) => (
            <button key={m} type="button" aria-pressed={d.methods.includes(m)} data-testid={`api-method-${m}`} onClick={() => toggle(m)}
              className={`nodrag px-1.5 py-0.5 rounded text-[10px] font-mono border ${d.methods.includes(m)
                ? "border-[var(--accent-brand)] text-[var(--text-primary)] bg-[var(--accent-brand-dim)]"
                : "border-[var(--border-hairline)] text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"}`}>
              {m}
            </button>
          ))}
        </div>
      </div>
      {d.methods.map((m) => (
        <CodeArea key={m} label={`${m} handler (empty: starter)`} value={d.bodies[m] ?? ""} rows={3} testId={`api-body-${m}`}
          onChange={(v) => update({ bodies: { ...d.bodies, [m]: v } })} />
      ))}
      <Collapsible label="Extra imports" value={d.imports} onChange={(v) => update({ imports: v })} />
    </NodeShell>
  );
});
