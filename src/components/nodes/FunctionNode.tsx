"use client";

import { Zap } from "lucide-react";
import { NodeShell } from "./NodeShell";
import { TextField, SelectField, CodeArea, DocsField } from "./fields";
import { RowListEditor } from "./RowListEditor";
import { useFlowStore } from "@/lib/flow-store";
import type { FunctionNodeData } from "@/types/flow";
import type { NodeProps } from "reactflow";

let counter = 0;
function rowId() {
  counter += 1;
  return `param-${Date.now()}-${counter}`;
}

type FunctionKind = "function" | "constructor" | "receive" | "fallback";

const KIND_LABEL: Record<FunctionKind, string> = {
  function: "Function",
  constructor: "Constructor",
  receive: "Receive",
  fallback: "Fallback",
};

function kindOf(data: FunctionNodeData): FunctionKind {
  if (data.isConstructor) return "constructor";
  return data.special ?? "function";
}

export function FunctionNode({ id, data, selected }: NodeProps<FunctionNodeData>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData<FunctionNodeData>);

  const kind = kindOf(data);
  const isPlain = kind === "function";
  const showParams = kind !== "receive";
  const showReturns = kind === "function" || kind === "fallback";
  const showVisibility = isPlain;

  function changeKind(next: FunctionKind) {
    switch (next) {
      case "function":
        updateNodeData(id, { isConstructor: false, special: undefined });
        break;
      case "constructor":
        updateNodeData(id, { isConstructor: true, special: undefined, noBody: false });
        break;
      case "receive":
        updateNodeData(id, {
          isConstructor: false,
          special: "receive",
          visibility: "external",
          stateMutability: "payable",
          noBody: false,
        });
        break;
      case "fallback":
        updateNodeData(id, {
          isConstructor: false,
          special: "fallback",
          visibility: "external",
          noBody: false,
        });
        break;
    }
  }

  const mutabilityOptions =
    kind === "constructor"
      ? [
          { value: "nonpayable", label: "nonpayable" },
          { value: "payable", label: "payable" },
        ]
      : [
          { value: "nonpayable", label: "nonpayable" },
          { value: "view", label: "view" },
          { value: "pure", label: "pure" },
          { value: "payable", label: "payable" },
        ];

  return (
    <NodeShell
      kind="function"
      icon={<Zap size={13} />}
      eyebrow={KIND_LABEL[kind]}
      title={isPlain ? data.name || "function" : kind === "constructor" ? "constructor" : `${kind}()`}
      selected={selected}
      width={290}
    >
      <SelectField
        label="Kind"
        value={kind}
        onChange={(v) => changeKind(v as FunctionKind)}
        options={[
          { value: "function", label: "function" },
          { value: "constructor", label: "constructor" },
          { value: "receive", label: "receive()  — plain ETH transfers" },
          { value: "fallback", label: "fallback()  — unmatched calls" },
        ]}
      />

      {isPlain && (
        <TextField
          label="Name"
          value={data.name}
          onChange={(v) => updateNodeData(id, { name: v })}
          mono
        />
      )}

      {kind !== "receive" && (
        <div className="flex gap-1.5">
          {showVisibility && (
            <div className="flex-1">
              <SelectField
                label="Visibility"
                value={data.visibility}
                onChange={(v) =>
                  updateNodeData(id, { visibility: v as FunctionNodeData["visibility"] })
                }
                options={[
                  { value: "public", label: "public" },
                  { value: "external", label: "external" },
                  { value: "internal", label: "internal" },
                  { value: "private", label: "private" },
                ]}
              />
            </div>
          )}
          <div className="flex-1">
            <SelectField
              label="Mutability"
              value={data.stateMutability}
              onChange={(v) =>
                updateNodeData(id, { stateMutability: v as FunctionNodeData["stateMutability"] })
              }
              options={mutabilityOptions}
            />
          </div>
        </div>
      )}

      {showParams && (
        <RowListEditor
          label="Parameters"
          rows={data.params}
          onChange={(params) => updateNodeData(id, { params })}
          newRow={() => ({ id: rowId(), name: "", type: "uint256" })}
          datalistId={`fn-param-types-${id}`}
        />
      )}

      {showReturns && (
        <RowListEditor
          label="Returns"
          rows={data.returns}
          onChange={(returns) => updateNodeData(id, { returns })}
          newRow={() => ({ id: rowId(), name: "", type: "uint256" })}
          datalistId={`fn-return-types-${id}`}
        />
      )}

      <TextField
        label="Modifiers & attributes"
        value={data.extraModifiers}
        onChange={(v) => updateNodeData(id, { extraModifiers: v })}
        placeholder="onlyOwner, virtual, override"
        mono
      />

      {isPlain && (
        <label className="flex items-center gap-1.5 mb-1.5 nodrag">
          <input
            type="checkbox"
            checked={!!data.noBody}
            onChange={(e) => updateNodeData(id, { noBody: e.target.checked })}
          />
          <span className="text-[10.5px] text-[var(--text-secondary)]">
            Declaration only (no body)
          </span>
        </label>
      )}

      {!data.noBody && (
        <CodeArea
          label="Body"
          value={data.body}
          onChange={(v) => updateNodeData(id, { body: v })}
          rows={4}
          placeholder="// Solidity statements…"
        />
      )}

      <div className="text-[10px] text-[var(--text-tertiary)]">
        Connect a Modifier node into this node&apos;s input to apply a custom modifier. Use
        &quot;Modifiers &amp; attributes&quot; for inherited ones and keywords like{" "}
        <code>virtual</code> / <code>override</code>.
      </div>

      <DocsField value={data.docs} onChange={(v) => updateNodeData(id, { docs: v })} />
    </NodeShell>
  );
}
