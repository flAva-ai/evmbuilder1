"use client";
import { memo } from "react";
import { FileText } from "lucide-react";
import type { NodeProps } from "reactflow";
import { NodeShell } from "./NodeShell";
import { TextField, CodeArea, Toggle, Collapsible } from "./fields";
import { RowListEditor } from "./RowListEditor";
import { useNode } from "./use-node";
import type { PageNodeData } from "@/types/frontend";

export const PageNode = memo(function PageNode({ id, data, selected }: NodeProps) {
  const d = data as unknown as PageNodeData;
  const { update, typeNames } = useNode<PageNodeData>(id);
  const route = d.route.trim().replace(/^\/+|\/+$/g, "");
  return (
    <NodeShell id={id} kind="page" icon={<FileText size={13} />} eyebrow="Page" title={d.name || "Page"}
      subtitle={`app/${route ? route + "/" : ""}page.tsx`} selected={selected} hasInput={false}>
      <TextField label="Name" value={d.name} onChange={(v) => update({ name: v })} mono testId="page-name" />
      <TextField label="Route" value={d.route} onChange={(v) => update({ route: v })} placeholder="(home) · about · blog/[slug]" mono testId="page-route" />
      <Toggle label="Client component" checked={d.client} onChange={(v) => update({ client: v })} hint="Automatic with state, hooks or event handlers" />
      <RowListEditor label="State" rows={d.state} onChange={(state) => update({ state })} datalistId={`page-state-${id}`}
        valuePlaceholder="initial" typeSuggestions={typeNames} testId="page-state" />
      <CodeArea label="JSX (empty: renders the connected components)" value={d.jsx} onChange={(v) => update({ jsx: v })} rows={4} placeholder="<main>…</main>" />
      <Collapsible label="Extra imports" value={d.imports} onChange={(v) => update({ imports: v })} placeholder={'import Link from "next/link";'} />
    </NodeShell>
  );
});
