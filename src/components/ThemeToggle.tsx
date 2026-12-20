"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { setTheme, useThemeChoice, type ThemeChoice } from "@/lib/theme";

const OPTIONS: { v: ThemeChoice; label: string; icon: React.ReactNode }[] = [
  { v: "light", label: "Light", icon: <Sun size={13} /> },
  { v: "dark", label: "Dark", icon: <Moon size={13} /> },
  { v: "system", label: "Match device", icon: <Monitor size={13} /> },
];

/** Light / Dark / Match device. Compact enough for a header; each button is a labelled radio. */
export function ThemeToggle({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  const choice = useThemeChoice();
  if (compact) {
    // One small button that steps Light -> Dark -> Match device, for crowded headers.
    const order: ThemeChoice[] = ["light", "dark", "system"];
    const next = order[(order.indexOf(choice) + 1) % order.length];
    const cur = OPTIONS.find((o) => o.v === choice)!;
    return (
      <button
        onClick={() => setTheme(next)}
        data-testid="theme-cycle"
        aria-label={`Theme: ${cur.label}. Switch to ${OPTIONS.find((o) => o.v === next)!.label}`}
        title={`Theme: ${cur.label}. Click for ${OPTIONS.find((o) => o.v === next)!.label}`}
        className={`flex items-center justify-center w-8 h-8 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] shrink-0 ${className}`}
      >
        {cur.icon}
      </button>
    );
  }
  return (
    <div role="radiogroup" aria-label="Theme" data-testid="theme-toggle" className={`inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-0.5 ${className}`}>
      {OPTIONS.map((o) => (
        <button
          key={o.v}
          role="radio"
          aria-checked={choice === o.v}
          aria-label={o.label}
          title={o.label}
          data-testid={`theme-${o.v}`}
          onClick={() => setTheme(o.v)}
          className={`flex items-center justify-center w-7 h-7 rounded-md transition-colors ${choice === o.v ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm" : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"}`}
        >
          {o.icon}
        </button>
      ))}
    </div>
  );
}
