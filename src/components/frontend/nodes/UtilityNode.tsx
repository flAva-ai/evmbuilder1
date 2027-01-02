"use client";
import { memo } from "react";
import { Wrench } from "lucide-react";
import type { NodeProps } from "reactflow";
import { NodeShell } from "./NodeShell";
import { TextField, CodeArea, Toggle, Collapsible } from "./fields";
import { RowListEditor } from "./RowListEditor";
import { useNode } from "./use-node";
import type { UtilityNodeData } from "@/types/frontend";

export const UtilityNode = memo(function UtilityNode({ id, data, selected }: NodeProps) {
  const d = data as unknown as UtilityNodeData;
  const { update, typeNames } = useNode<UtilityNodeData>(id);
  return (
    <NodeShell id={id} kind="utility" icon={<Wrench size={13} />} eyebrow="Utility" title={d.name || "Utility"}
      subtitle={`lib/${d.name || "…"}.ts`} selected={selected}>
      <TextField label="Name" value={d.name} onChange={(v) => update({ name: v })} mono testId="utility-name" />
      <RowListEditor label="Parameters" rows={d.params} onChange={(params) => update({ params })} datalistId={`util-params-${id}`}
        optional typeSuggestions={typeNames} testId="utility-params" />
      <TextField label="Returns" value={d.returnType} onChange={(v) => update({ returnType: v })} placeholder="string" mono testId="utility-returns" />
      <Toggle label="async" checked={d.isAsync} onChange={(v) => update({ isAsync: v })} hint="Wraps the return type in Promise<…>" />
      <CodeArea label="Body" value={d.body} onChange={(v) => update({ body: v })} rows={4} testId="utility-body" />
      <Collapsible label="Extra imports" value={d.imports} onChange={(v) => update({ imports: v })} />
    </NodeShell>
  );
});
