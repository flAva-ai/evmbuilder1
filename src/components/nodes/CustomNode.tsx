"use client";

import { Braces } from "lucide-react";
import { NodeShell } from "./NodeShell";
import { TextField, SelectField, CodeArea } from "./fields";
import { useFlowStore } from "@/lib/flow-store";
import type { CustomNodeData, CustomScope } from "@/types/flow";
import type { NodeProps } from "reactflow";

const SCOPE_EYEBROW: Record<CustomScope, string> = {
  member: "Custom code",
  file: "Custom code · file level",
  header: "Custom code · header",
};

export function CustomNode({ id, data, selected }: NodeProps<CustomNodeData>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData<CustomNodeData>);
  const disconnectIncoming = useFlowStore((s) => s.disconnectIncoming);
  const connected = useFlowStore((s) => s.edges.some((e) => e.target === id));

  const scope: CustomScope = data.scope ?? "member";
  const warnings =
    scope === "member" && !connected
      ? ["Connect this to a contract or it won't be in the code"]
      : [];

  function changeScope(next: CustomScope) {
    updateNodeData(id, { scope: next });
    // Only member-scope code hangs off a contract.
    if (next !== "member") disconnectIncoming(id);
  }

  return (
    <NodeShell
      kind="custom"
      icon={<Braces size={13} />}
      eyebrow={SCOPE_EYEBROW[scope]}
      title={data.label || "Custom code"}
      hasInput={scope === "member"}
      hasOutput={false}
      selected={selected}
      width={330}
      warnings={warnings}
    >
      <TextField
        label="Label"
        value={data.label}
        onChange={(v) => updateNodeData(id, { label: v })}
      />
      <SelectField
        label="Where it goes"
        value={scope}
        onChange={(v) => changeScope(v as CustomScope)}
        options={[
          { value: "member", label: "Inside a contract" },
          { value: "file", label: "Top of file, before contracts" },
          { value: "header", label: "File header (imports, pragmas)" },
        ]}
      />
      <CodeArea
        label="Solidity (emitted exactly as written)"
        value={data.code}
        onChange={(v) => updateNodeData(id, { code: v })}
        rows={8}
        placeholder="enum Status { Active, Paused }"
      />
      <div className="text-[10px] text-[var(--text-tertiary)]">
        For anything the other nodes can&apos;t express — enums, custom errors,{" "}
        <code>using … for</code>, interfaces, libraries, imports.
      </div>
    </NodeShell>
  );
}
