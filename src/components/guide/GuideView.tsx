"use client";

import { AdSlot } from "@/components/ads/AdSlot";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { FeedbackLink } from "@/components/FeedbackDialog";
import { GUIDE, GUIDE_STEP_COUNT, type GuideFamily } from "@/lib/guide-content";

const KEY = "afb.guide.v1";
const card = "rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4";
const FILTERS: { id: "all" | "evm" | "solana"; label: string }[] = [{ id: "all", label: "Everything" }, { id: "evm", label: "EVM" }, { id: "solana", label: "Solana" }];
const badge = (f: GuideFamily) => (f === "both" ? "EVM and Solana" : f === "evm" ? "EVM" : "Solana");

export function GuideView() {
  const [done, setDone] = useState<Record<string, true>>({});
  const [filter, setFilter] = useState<"all" | "evm" | "solana">("all");
  useEffect(() => {
    const t = setTimeout(() => {
      try { setDone(JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Record<string, true>); } catch { /* storage blocked */ }
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const toggle = (id: string) =>
    setDone((d) => {
      const n = { ...d };
      if (n[id]) delete n[id]; else n[id] = true;
      try { window.localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* storage blocked */ }
      return n;
    });
  const shown = useMemo(
    () => GUIDE.map((s) => ({ ...s, items: s.items.filter((i) => filter === "all" || i.family === "both" || i.family === filter) })).filter((s) => s.items.length),
    [filter],
  );
  const count = Object.keys(done).length;

  return (
    <div className="min-h-screen bg-[var(--bg-void)] text-[var(--text-primary)]">
      <header className="flex items-center gap-3 px-4 sm:px-6 h-12 border-b border-[var(--border-hairline)]">
        <Link href="/" className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"><ArrowLeft size={13} /> Back to the builder</Link>
        <div className="flex-1" />
        <FeedbackLink className="text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline" />
        <ThemeToggle />
      </header>
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-6" data-testid="guide">
        <div>
          <h1 className="text-[20px] font-semibold">Getting started with Flava</h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">A walkthrough of every tool, for people who have never used it. Tick a step when you have tried it; your progress stays in this browser.</p>
          <p className="text-[12.5px] text-[var(--text-secondary)] mt-2">Prefer to learn by doing? <Link href="/?tour=evm" className="text-[var(--accent-signal)] hover:underline" data-testid="guide-tour-evm">Take the interactive tour for an EVM contract</Link> or <Link href="/?tour=solana" className="text-[var(--accent-signal)] hover:underline" data-testid="guide-tour-solana">for a Solana program</Link>.</p>
          <div className="mt-3 flex items-center gap-2 flex-wrap">
            <span className="text-[12px] text-[var(--text-secondary)]" data-testid="guide-progress">{count} of {GUIDE_STEP_COUNT} tried</span>
            <div className="flex-1" />
            {FILTERS.map((f) => (
              <button key={f.id} onClick={() => setFilter(f.id)} aria-pressed={filter === f.id} data-testid={`guide-filter-${f.id}`} className={`text-[11.5px] px-2.5 py-1 rounded-md border ${filter === f.id ? "border-[var(--accent-avax)] text-[var(--text-primary)]" : "border-[var(--border-hairline)] text-[var(--text-secondary)]"}`}>{f.label}</button>
            ))}
          </div>
        </div>
        <nav className={card} aria-label="Contents" data-testid="guide-toc">
          <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-[12.5px]">
            {shown.map((s) => <li key={s.id}><a className="text-[var(--accent-signal)] hover:underline" href={`#${s.id}`}>{s.title}</a></li>)}
          </ul>
        </nav>
        {shown.map((s) => (
          <section key={s.id} id={s.id} className="space-y-3 scroll-mt-4" data-testid={`guide-section-${s.id}`}>
            <div>
              <h2 className="text-[16px] font-semibold">{s.title}</h2>
              <p className="text-[12.5px] text-[var(--text-secondary)]">{s.intro}</p>
            </div>
            {s.items.map((i) => (
              <article key={i.id} id={i.id} className={`${card} scroll-mt-4`} data-testid={`guide-item-${i.id}`}>
                <div className="flex items-start gap-3">
                  <button
                    onClick={() => toggle(i.id)}
                    role="checkbox"
                    aria-checked={!!done[i.id]}
                    aria-label={`Mark "${i.title}" as tried`}
                    data-testid={`guide-check-${i.id}`}
                    className={`mt-0.5 w-5 h-5 rounded border shrink-0 flex items-center justify-center ${done[i.id] ? "bg-[var(--accent-signal)] border-[var(--accent-signal)] text-[var(--bg-void)]" : "border-[var(--border-strong)]"}`}
                  >
                    {done[i.id] && <Check size={12} />}
                  </button>
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <h3 className="text-[14px] font-semibold">{i.title}</h3>
                      <span className="text-[10.5px] text-[var(--text-tertiary)]">{badge(i.family)}</span>
                    </div>
                    <p className="text-[12px] text-[var(--text-tertiary)]">Where: {i.where}</p>
                    <p className="text-[12.5px] text-[var(--text-secondary)]">{i.what}</p>
                    <ol className="list-decimal pl-5 space-y-1 text-[12.5px] text-[var(--text-primary)]">
                      {i.steps.map((st, n) => <li key={n}>{st}</li>)}
                    </ol>
                    {i.needs && <p className="text-[11.5px] text-[var(--text-secondary)]">Needs: {i.needs}</p>}
                    {i.careful && <p className="text-[11.5px] text-[var(--accent-warn)]">Careful: {i.careful}</p>}
                  </div>
                </div>
              </article>
            ))}
          </section>
        ))}
        <AdSlot placement="guide" className="mt-8" />
      </main>
    </div>
  );
}
