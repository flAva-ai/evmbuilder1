"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";

const LABEL = "block text-[9.5px] uppercase tracking-wide text-[var(--text-tertiary)] mb-0.5";
const INPUT = "nodrag w-full text-[11.5px] bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md px-2 py-1 text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--border-strong)]";

export function TextField({ label, value, onChange, placeholder, mono, testId }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; mono?: boolean; testId?: string;
}) {
  return (
    <label className="block mb-1.5">
      <span className={LABEL}>{label}</span>
      <input
        className={`${INPUT} ${mono ? "font-mono" : ""}`}
        value={value}
        placeholder={placeholder}
        data-testid={testId}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function SelectField({ label, value, onChange, options }: {
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[];
}) {
  return (
    <label className="block mb-1.5">
      <span className={LABEL}>{label}</span>
      <select className={INPUT} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

export function CodeArea({ label, value, onChange, rows = 3, placeholder, testId }: {
  label: string; value: string; onChange: (v: string) => void; rows?: number; placeholder?: string; testId?: string;
}) {
  return (
    <label className="block mb-1.5">
      <span className={LABEL}>{label}</span>
      <textarea
        className="nodrag nowheel thin-scroll w-full text-[10.5px] leading-snug font-mono bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md p-2 text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] resize-none focus:outline-none focus:border-[var(--border-strong)]"
        rows={rows}
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        data-testid={testId}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function Toggle({ label, checked, onChange, hint, testId }: {
  label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string; testId?: string;
}) {
  return (
    <label className="nodrag flex items-center gap-1.5 mb-1.5 cursor-pointer text-[11px] text-[var(--text-secondary)]" title={hint}>
      <input type="checkbox" checked={checked} data-testid={testId} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** A code box that stays folded until needed, with a one-line preview. */
export function Collapsible({ label, value, onChange, placeholder, rows = 3, testId }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const has = value.trim().length > 0;
  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="nodrag flex w-full items-center gap-1 text-left text-[9.5px] uppercase tracking-wide text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
      >
        <ChevronRight size={10} className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
        <span>{label}</span>
        {has && !open && (
          <span className="ml-1 min-w-0 flex-1 truncate normal-case tracking-normal font-mono text-[var(--text-tertiary)]">
            {value.trim().split("\n")[0]}
          </span>
        )}
      </button>
      {open && <CodeArea label="" value={value} onChange={onChange} rows={rows} placeholder={placeholder} testId={testId} />}
    </div>
  );
}

export const TS_TYPES = [
  "string", "number", "boolean", "bigint", "Date", "ReactNode", "unknown",
  "string[]", "number[]", "string | null", "() => void", "(value: string) => void",
  "Record<string, string>", "Record<string, unknown>",
];
