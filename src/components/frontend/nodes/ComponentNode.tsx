"use client";
import { memo } from "react";
import { Puzzle } from "lucide-react";
import type { NodeProps } from "reactflow";
import { NodeShell } from "./NodeShell";
import { TextField, CodeArea, Toggle, Collapsible } from "./fields";
import { RowListEditor } from "./RowListEditor";
import { useNode } from "./use-node";
import type { ComponentNodeData } from "@/types/frontend";

export const ComponentNode = memo(function ComponentNode({ id, data, selected }: NodeProps) {
  const d = data as unknown as ComponentNodeData;
  const { update, typeNames } = useNode<ComponentNodeData>(id);
  return (
    <NodeShell id={id} kind="component" icon={<Puzzle size={13} />} eyebrow="Component" title={d.name || "Component"}
      subtitle={`components/${d.name || "…"}.tsx`} selected={selected}>
      <TextField label="Name" value={d.name} onChange={(v) => update({ name: v })} mono testId="component-name" />
      <RowListEditor label="Props" rows={d.props} onChange={(props) => update({ props })} datalistId={`comp-props-${id}`}
        optional typeSuggestions={typeNames} testId="component-props" />
      <RowListEditor label="State" rows={d.state} onChange={(state) => update({ state })} datalistId={`comp-state-${id}`}
        valuePlaceholder="initial" typeSuggestions={typeNames} testId="component-state" />
      <div className="flex gap-3">
        <Toggle label="Children" checked={d.hasChildren} onChange={(v) => update({ hasChildren: v })} hint="Adds children?: ReactNode" />
        <Toggle label="Client" checked={d.client} onChange={(v) => update({ client: v })} hint={'Adds "use client". Automatic with state, hooks or event handlers.'} />
      </div>
      <CodeArea label="Logic (handlers, derived values)" value={d.logic} onChange={(v) => update({ logic: v })} rows={3} placeholder="const inc = () => setCount((c) => c + 1);" />
      <CodeArea label="JSX (empty: renders children + connected)" value={d.jsx} onChange={(v) => update({ jsx: v })} rows={4} placeholder="<div>…</div>" testId="component-jsx" />
      <Collapsible label="Extra imports" value={d.imports} onChange={(v) => update({ imports: v })} placeholder={'import clsx from "clsx";'} />
    </NodeShell>
  );
});
