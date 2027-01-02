"use client";

import { Plus, X } from "lucide-react";
import type { Row } from "@/types/frontend";
import { row as makeRow } from "@/lib/frontend/store";
import { TS_TYPES } from "./fields";

interface Props {
  label: string;
  rows: Row[];
  onChange: (rows: Row[]) => void;
  datalistId: string;
  /** Show the "?" (optional) checkbox. */
  optional?: boolean;
  /** Show a third input for `Row.value` with this placeholder (state initial value, enum value). */
  valuePlaceholder?: string;
  /** Hide the type input (enum members). */
  noType?: boolean;
  defaultType?: string;
  /** Extra type names from connected Type nodes, offered as suggestions. */
  typeSuggestions?: string[];
  testId?: string;
}

const CELL = "nodrag min-w-0 text-[10.5px] bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded px-1.5 py-0.5 text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--border-strong)]";

export function RowListEditor({
  label, rows, onChange, datalistId, optional, valuePlaceholder, noType, defaultType = "string", typeSuggestions = [], testId,
}: Props) {
  const update = (id: string, patch: Partial<Row>) => onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const remove = (id: string) => onChange(rows.filter((r) => r.id !== id));

  return (
    <div className="mb-1.5" data-testid={testId}>
      <div className="flex items-center justify-between mb-1">
        <span className="text-[9.5px] uppercase tracking-wide text-[var(--text-tertiary)]">{label}</span>
        <button
          type="button"
          data-testid={testId ? `${testId}-add` : undefined}
          onClick={() => onChange([...rows, makeRow("", noType ? "" : defaultType)])}
          className="nodrag flex items-center gap-0.5 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <Plus size={11} /> Add
        </button>
      </div>

      <datalist id={datalistId}>
        {[...TS_TYPES, ...typeSuggestions].map((t) => <option key={t} value={t} />)}
      </datalist>

      {rows.length === 0 && <div className="text-[10px] text-[var(--text-tertiary)] italic">none</div>}

      <div className="space-y-1">
        {rows.map((r) => (
          <div key={r.id} className="flex items-center gap-1" data-testid="row">
            <input
              className={`${CELL} flex-1`}
              value={r.name}
              placeholder={noType ? "MEMBER" : "name"}
              aria-label={`${label} name`}
              onChange={(e) => update(r.id, { name: e.target.value })}
            />
            {!noType && (
              <input
                className={`${CELL} font-mono ${valuePlaceholder ? "w-[72px]" : "w-[96px]"} shrink-0`}
                value={r.type}
                placeholder="type"
                list={datalistId}
                aria-label={`${label} type`}
                onChange={(e) => update(r.id, { type: e.target.value })}
              />
            )}
            {valuePlaceholder !== undefined && (
              <input
                className={`${CELL} font-mono w-[56px] shrink-0`}
                value={r.value ?? ""}
                placeholder={valuePlaceholder}
                aria-label={`${label} value`}
                onChange={(e) => update(r.id, { value: e.target.value })}
              />
            )}
            {optional && (
              <label className="nodrag flex items-center gap-0.5 shrink-0 text-[9.5px] text-[var(--text-tertiary)]" title="Optional">
                <input type="checkbox" checked={!!r.optional} aria-label="optional" onChange={(e) => update(r.id, { optional: e.target.checked })} />?
              </label>
            )}
            <button type="button" onClick={() => remove(r.id)} aria-label="Remove row" className="nodrag text-[var(--text-tertiary)] hover:text-[var(--accent-critical)] shrink-0">
              <X size={12} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
