"use client";

import { useMemo } from "react";
import { FileCode2 } from "lucide-react";
import { NodeShell } from "./NodeShell";
import { TextField, SelectField, DocsField } from "./fields";
import { useFlowStore } from "@/lib/flow-store";
import type { ContractKind, ContractNodeData } from "@/types/flow";
import type { NodeProps } from "reactflow";

const KIND_EYEBROW: Record<ContractKind, string> = {
  contract: "Contract",
  abstract: "Abstract contract",
  interface: "Interface",
  library: "Library",
};

export function ContractNode({ id, data, selected }: NodeProps<ContractNodeData>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData<ContractNodeData>);
  const nodes = useFlowStore((s) => s.nodes);
  const edges = useFlowStore((s) => s.edges);
  const kind = data.kind ?? "contract";

  // Detect conflicts the same way the compiler does: duplicate state/struct names.
  const { errors, warnings } = useMemo(() => {
    const memberIds = edges.filter((e) => e.source === id).map((e) => e.target);
    const members = nodes.filter((n) => memberIds.includes(n.id));
    const named = members.filter((n) => ["variable", "mapping", "struct"].includes(n.type ?? ""));
    const names: string[] = [];
    const dupes = new Set<string>();
    for (const n of named) {
      const name = (n.data as { name?: string }).name ?? "";
      if (name && names.includes(name)) dupes.add(name);
      names.push(name);
    }
    const errs = dupes.size > 0
      ? [`Duplicate member name${dupes.size > 1 ? "s" : ""}: ${[...dupes].join(", ")}`]
      : [];
    const hasLogic = members.some((n) => n.type === "function" || n.type === "custom");
    const warns =
      !hasLogic && (kind === "contract" || kind === "abstract")
        ? ["No Function nodes connected"]
        : [];
    return { errors: errs, warnings: warns };
  }, [id, nodes, edges, kind]);

  return (
    <NodeShell
      kind="contract"
      icon={<FileCode2 size={13} />}
      eyebrow={KIND_EYEBROW[kind]}
      title={data.name || "Contract"}
      hasInput={false}
      selected={selected}
      width={270}
      errors={errors}
      warnings={warnings}
    >
      <TextField
        label="Name"
        value={data.name}
        onChange={(v) => updateNodeData(id, { name: v })}
        mono
      />
      <SelectField
        label="Kind"
        value={kind}
        onChange={(v) => updateNodeData(id, { kind: v as ContractKind })}
        options={[
          { value: "contract", label: "contract" },
          { value: "abstract", label: "abstract contract" },
          { value: "interface", label: "interface" },
          { value: "library", label: "library" },
        ]}
      />
      {kind !== "library" && (
        <TextField
          label="Inherits from (comma-separated)"
          value={data.inherits}
          onChange={(v) => updateNodeData(id, { inherits: v })}
          placeholder="ERC20, Ownable"
          mono
        />
      )}
      {(kind === "contract" || kind === "abstract") && (
        <TextField
          label="Base constructor calls (optional)"
          value={data.baseConstructorCalls}
          onChange={(v) => updateNodeData(id, { baseConstructorCalls: v })}
          placeholder='ERC20("MyToken", "MTK") Ownable(msg.sender)'
          mono
        />
      )}
      <div className="flex gap-1.5">
        <div className="flex-1">
          <TextField
            label="Pragma"
            value={data.pragma}
            onChange={(v) => updateNodeData(id, { pragma: v })}
            mono
          />
        </div>
        <div className="flex-1">
          <TextField
            label="License"
            value={data.license}
            onChange={(v) => updateNodeData(id, { license: v })}
            mono
          />
        </div>
      </div>
      <SelectField
        label="Member order in code"
        value={data.memberOrder ?? "grouped"}
        onChange={(v) => updateNodeData(id, { memberOrder: v as ContractNodeData["memberOrder"] })}
        options={[
          { value: "grouped", label: "Grouped (state → functions)" },
          { value: "source", label: "As created / imported" },
        ]}
      />
      <div className="mt-1 text-[10px] text-[var(--text-tertiary)]">
        Connect Variable, Struct, Mapping, Function, Modifier, Event or Custom code nodes to make
        them members.
      </div>
      <DocsField value={data.docs} onChange={(v) => updateNodeData(id, { docs: v })} />
    </NodeShell>
  );
}
