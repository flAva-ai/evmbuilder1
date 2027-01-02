"use client";
import { memo } from "react";
import { Anchor } from "lucide-react";
import type { NodeProps } from "reactflow";
import { NodeShell } from "./NodeShell";
import { TextField, CodeArea, Collapsible } from "./fields";
import { RowListEditor } from "./RowListEditor";
import { useNode } from "./use-node";
import type { HookNodeData } from "@/types/frontend";

export const HookNode = memo(function HookNode({ id, data, selected }: NodeProps) {
  const d = data as unknown as HookNodeData;
  const { update, typeNames } = useNode<HookNodeData>(id);
  return (
    <NodeShell id={id} kind="hook" icon={<Anchor size={13} />} eyebrow="Hook" title={d.name || "Hook"}
      subtitle={`hooks/${d.name || "…"}.ts`} selected={selected}>
      <TextField label="Name" value={d.name} onChange={(v) => update({ name: v })} mono testId="hook-name" />
      <RowListEditor label="Parameters" rows={d.params} onChange={(params) => update({ params })} datalistId={`hook-params-${id}`}
        optional typeSuggestions={typeNames} testId="hook-params" />
      <TextField label="Returns (empty: inferred)" value={d.returnType} onChange={(v) => update({ returnType: v })} placeholder="readonly [boolean, () => void]" mono />
      <CodeArea label="Body" value={d.body} onChange={(v) => update({ body: v })} rows={5} testId="hook-body" />
      <Collapsible label="Extra imports" value={d.imports} onChange={(v) => update({ imports: v })} />
    </NodeShell>
  );
});
