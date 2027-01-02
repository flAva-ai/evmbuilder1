"use client";
import { memo } from "react";
import { PanelsTopLeft } from "lucide-react";
import type { NodeProps } from "reactflow";
import { NodeShell } from "./NodeShell";
import { TextField } from "./fields";
import { useNode } from "./use-node";
import type { LayoutNodeData } from "@/types/frontend";

export const LayoutNode = memo(function LayoutNode({ id, data, selected }: NodeProps) {
  const d = data as unknown as LayoutNodeData;
  const { update } = useNode<LayoutNodeData>(id);
  const route = d.route.trim().replace(/^\/+|\/+$/g, "");
  return (
    <NodeShell id={id} kind="layout" icon={<PanelsTopLeft size={13} />} eyebrow={route ? "Layout" : "Root layout"} title={d.name || "Layout"}
      subtitle={`app/${route ? route + "/" : ""}layout.tsx`} selected={selected} hasInput={false}>
      <TextField label="Name" value={d.name} onChange={(v) => update({ name: v })} mono testId="layout-name" />
      <TextField label="Route (empty = root)" value={d.route} onChange={(v) => update({ route: v })} placeholder="dashboard" mono testId="layout-route" />
      <TextField label="Title" value={d.title} onChange={(v) => update({ title: v })} placeholder="Shown in the tab" />
      <TextField label="Description" value={d.description} onChange={(v) => update({ description: v })} />
      <TextField label="className" value={d.className} onChange={(v) => update({ className: v })} placeholder="min-h-screen antialiased" mono />
    </NodeShell>
  );
});
