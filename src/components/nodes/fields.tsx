"use client";

import { useState } from "react";
import { MessageSquareText } from "lucide-react";

interface FieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  mono?: boolean;
  list?: string;
}

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  mono,
  list,
}: FieldProps) {
  return (
    <label className="block mb-1.5">
      <span className="block text-[9.5px] uppercase tracking-wide text-[var(--text-tertiary)] mb-0.5">
        {label}
      </span>
      <input
        className={`nodrag w-full text-[11.5px] bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md px-2 py-1 text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--border-strong)] ${
          mono ? "font-mono" : ""
        }`}
        value={value}
        placeholder={placeholder}
        list={list}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

interface SelectFieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}

export function SelectField({ label, value, onChange, options }: SelectFieldProps) {
  return (
    <label className="block mb-1.5">
      <span className="block text-[9.5px] uppercase tracking-wide text-[var(--text-tertiary)] mb-0.5">
        {label}
      </span>
      <select
        className="nodrag w-full text-[11.5px] bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md px-2 py-1 text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function CodeArea({
  label,
  value,
  onChange,
  rows = 3,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
}) {
  return (
    <label className="block mb-1.5">
      <span className="block text-[9.5px] uppercase tracking-wide text-[var(--text-tertiary)] mb-0.5">
        {label}
      </span>
      <textarea
        className="nodrag thin-scroll w-full text-[10.5px] leading-snug font-mono bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md p-2 text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] resize-none focus:outline-none focus:border-[var(--border-strong)]"
        rows={rows}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export const SOLIDITY_TYPES = [
  "uint256",
  "uint8",
  "int256",
  "address",
  "bool",
  "string",
  "bytes32",
  "bytes",
  "uint256[]",
  "address[]",
];

/**
 * Collapsible comment box for a declaration. Text that starts with `//` or
 * `/*` (what the importer stores) is emitted as written; plain text becomes
 * `///` NatSpec above the declaration.
 */
export function DocsField({
  value,
  onChange,
}: {
  value?: string;
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const text = value ?? "";
  const hasText = text.trim().length > 0;
  const preview = text.trim().split("\n")[0]?.replace(/^\s*(\/\/\/?|\/\*+|\*)\s?/, "");

  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="nodrag flex w-full items-center gap-1 text-left text-[9.5px] uppercase tracking-wide text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
      >
        <MessageSquareText size={10} className="shrink-0" />
        <span>Comment</span>
        {hasText && !open && (
          <span className="ml-1 min-w-0 flex-1 truncate normal-case tracking-normal italic text-[var(--text-tertiary)]">
            {preview}
          </span>
        )}
      </button>
      {open && (
        <textarea
          className="nodrag thin-scroll mt-1 w-full text-[10.5px] leading-snug font-mono bg-[var(--bg-raised)] border border-[var(--border-hairline)] rounded-md p-2 text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] resize-none focus:outline-none focus:border-[var(--border-strong)]"
          rows={3}
          value={text}
          placeholder="Shown above this declaration (NatSpec, notes…)"
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}
