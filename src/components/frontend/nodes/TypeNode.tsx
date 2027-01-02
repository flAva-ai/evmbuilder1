"use client";
import { memo } from "react";
import { Braces } from "lucide-react";
import type { NodeProps } from "reactflow";
import { NodeShell } from "./NodeShell";
import { TextField, SelectField } from "./fields";
import { RowListEditor } from "./RowListEditor";
import { useNode } from "./use-node";
import type { TypeNodeData, TypeKind } from "@/types/frontend";

export const TypeNode = memo(function TypeNode({ id, data, selected }: NodeProps) {
  const d = data as unknown as TypeNodeData;
  const { update, typeNames } = useNode<TypeNodeData>(id);
  return (
    <NodeShell id={id} kind="type" icon={<Braces size={13} />} eyebrow={d.kind === "enum" ? "Enum" : d.kind === "type" ? "Type alias" : "Interface"}
      title={d.name || "Type"} subtitle={`types/${d.name || "…"}.ts`} selected={selected} hasOutput={d.kind !== "enum"}>
      <TextField label="Name" value={d.name} onChange={(v) => update({ name: v })} mono testId="type-name" />
      <SelectField label="Kind" value={d.kind} onChange={(v) => update({ kind: v as TypeKind })}
        options={[{ value: "interface", label: "interface" }, { value: "type", label: "type alias" }, { value: "enum", label: "enum" }]} />
      {d.kind === "interface" && (
        <RowListEditor label="Fields" rows={d.fields} onChange={(fields) => update({ fields })} datalistId={`type-fields-${id}`}
          optional typeSuggestions={typeNames.filter((n) => n !== d.name)} testId="type-fields" />
      )}
      {d.kind === "enum" && (
        <RowListEditor label="Members" rows={d.fields} onChange={(fields) => update({ fields })} datalistId={`type-members-${id}`}
          noType valuePlaceholder={'"value"'} testId="type-members" />
      )}
      {d.kind === "type" && (
        <TextField label="Type" value={d.alias} onChange={(v) => update({ alias: v })} placeholder={'"draft" | "published"'} mono testId="type-alias" />
      )}
    </NodeShell>
  );
});
