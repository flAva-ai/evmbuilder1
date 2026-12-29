"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { TOUR_STEPS } from "@/lib/tour-steps";
import { useAuthStore } from "@/lib/auth-store";
import { useFlowStore } from "@/lib/flow-store";
import { useTourStore } from "@/lib/tour-store";

interface Box { top: number; left: number; width: number; height: number }
const PAD = 6;
const CARD_W = 340;

function visibleBox(sel?: string): Box | null {
  if (!sel) return null;
  const els = Array.from(document.querySelectorAll<HTMLElement>(sel));
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    if (r.right < 0 || r.bottom < 0 || r.left > window.innerWidth || r.top > window.innerHeight) continue;
    return { top: r.top, left: r.left, width: r.width, height: r.height };
  }
  return null;
}

type Side = "right" | "left" | "top" | "bottom";
interface R { left: number; top: number; width: number; height: number }

/** Rectangles of everything on the canvas, so the card can stay off the nodes the person has to drag between. */
function nodeBoxes(): R[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".react-flow__node")).map((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left - 8, top: r.top - 8, width: r.width + 16, height: r.height + 16 };
  });
}
const overlap = (a: R, b: R) => Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));

function place(box: Box | null, h: number, want?: Side) {
  const vw = window.innerWidth, vh = window.innerHeight;
  if (vw < 640) return { left: 12, top: Math.max(12, vh - h - 12), width: vw - 24, docked: true };
  if (!box) return { left: Math.round((vw - CARD_W) / 2), top: Math.round(Math.max(24, (vh - h) / 2)), width: CARD_W, docked: false };
  const gap = 14;
  const clamp = (left: number, top: number) => ({ left: Math.min(Math.max(8, left), vw - CARD_W - 8), top: Math.min(Math.max(8, top), vh - h - 8) });
  const bySide: Record<Side, { left: number; top: number }> = {
    right: { left: box.left + box.width + gap, top: box.top },
    left: { left: box.left - gap - CARD_W, top: box.top },
    bottom: { left: box.left, top: box.top + box.height + gap },
    top: { left: box.left, top: box.top - gap - h },
  };
  const sides = ([want, "right", "bottom", "left", "top"].filter(Boolean) as Side[]).filter((x, i, arr) => arr.indexOf(x) === i);
  const candidates = [
    ...sides.map((x) => clamp(bySide[x].left, bySide[x].top)),
    clamp(vw - CARD_W - 16, vh - h - 16),
    clamp(vw - CARD_W - 16, 70),
    clamp(16, vh - h - 16),
  ];
  const avoid = nodeBoxes();
  const target: R = { left: box.left - PAD, top: box.top - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 };
  let best = candidates[0], bestScore = Infinity;
  for (const c of candidates) {
    const rect: R = { ...c, width: CARD_W, height: h };
    const score = avoid.reduce((n, r) => n + overlap(rect, r), 0) + overlap(rect, target) * 4;
    if (score < bestScore) { best = c; bestScore = score; }
    if (score === 0) break;
  }
  return { ...best, width: CARD_W, docked: false };
}

/** /?tour=evm or /?tour=solana (from the guide page): picks that builder and starts its tour once the page is ready. Lives outside the sign-in gate. */
export function TourFromUrl() {
  useEffect(() => {
    const t = setTimeout(() => {
      const p = new URLSearchParams(window.location.search).get("tour");
      if (p !== "evm" && p !== "solana") return;
      window.history.replaceState(null, "", window.location.pathname);
      if (!useAuthStore.getState().configured) useAuthStore.getState().chooseFamily(p);
      useTourStore.getState().start(p);
    }, 0);
    return () => clearTimeout(t);
  }, []);
  return null;
}

export function TourOverlay() {
  const { active, index, go, stop } = useTourStore();
  const steps = active ? TOUR_STEPS[active] : [];
  const step = steps[index];
  const [box, setBox] = useState<Box | null>(null);
  const [done, setDone] = useState(false);
  const [moving, setMoving] = useState(false);
  const [cardH, setCardH] = useState(220);
  const card = useRef<HTMLDivElement>(null);
  const advancing = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep every node on screen (and clear of the side panels) while the person builds.
  const nodeCount = useFlowStore((s) => s.nodes.length);
  useEffect(() => {
    if (!active || nodeCount === 0) return;
    const t = setTimeout(() => window.dispatchEvent(new Event("afb:fit-view")), 250);
    return () => clearTimeout(t);
  }, [active, nodeCount, index]);

  const next = useCallback(() => {
    if (!active) return;
    if (index >= steps.length - 1) stop(true);
    else go(index + 1);
  }, [active, index, steps.length, go, stop]);

  // Follow the target and the step's condition.
  useEffect(() => {
    if (!step) return;
    let scrolled = false;
    let first = true;
    let doneOnEntry = false;
    const tick = () => {
      const b = visibleBox(step.target);
      if (!b && step.target) {
        const el = document.querySelector<HTMLElement>(step.target);
        if (el && !scrolled) { scrolled = true; el.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" }); }
      }
      setBox(b);
      let d = false;
      try { d = step.done ? !!step.done() : false; } catch { d = false; }
      setDone(d);
      if (first) { first = false; doneOnEntry = d; }
      // A step that was already done when it appeared (the person went Back, or did it ahead of time) waits for Next.
      if (d && !step.manual && !doneOnEntry && !advancing.current) {
        setMoving(true);
        advancing.current = setTimeout(() => { advancing.current = null; setMoving(false); next(); }, 750);
      }
      if (!d && advancing.current) { clearTimeout(advancing.current); advancing.current = null; setMoving(false); }
      if (card.current) setCardH(card.current.offsetHeight);
    };
    tick();
    const t = setInterval(tick, 250);
    window.addEventListener("resize", tick);
    return () => {
      clearInterval(t);
      window.removeEventListener("resize", tick);
      if (advancing.current) { clearTimeout(advancing.current); advancing.current = null; }
      setMoving(false);
    };
  }, [step, next]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") stop(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, stop]);

  if (!active || !step) return null;
  const pos = place(box, cardH, step.placement);
  const isLast = index === steps.length - 1;
  const needsAction = !!step.done && !done;
  const phonePalette = !box && step.target?.includes("palette") && typeof window !== "undefined" && window.innerWidth < 1024;

  return (
    <div className="fixed inset-0 z-[100] pointer-events-none" data-testid="tour" role="dialog" aria-label="Guided tour">
      {box ? (
        <div
          className="absolute rounded-lg transition-all duration-200"
          data-testid="tour-spot"
          style={{ top: box.top - PAD, left: box.left - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2, boxShadow: "0 0 0 9999px rgba(0,0,0,0.55), 0 0 0 2px var(--accent-signal)" }}
        />
      ) : (
        <div className="absolute inset-0 bg-black/55" />
      )}
      <div
        ref={card}
        className="absolute pointer-events-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl p-4"
        style={{ left: pos.left, top: pos.top, width: pos.width }}
        data-testid="tour-card"
      >
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <div className="text-[10.5px] uppercase tracking-wider text-[var(--text-tertiary)]" data-testid="tour-progress">Step {index + 1} of {steps.length}</div>
            <h3 className="text-[14px] font-semibold mt-0.5" data-testid="tour-title">{step.title}</h3>
          </div>
          <button onClick={() => stop()} aria-label="Close the tour" className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)] p-0.5" data-testid="tour-close"><X size={14} /></button>
        </div>
        <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed mt-2">{step.body}</p>
        {phonePalette && <p className="text-[11.5px] text-[var(--text-secondary)] mt-1.5">The node panel is hidden on small screens: open it with the menu button at the top left.</p>}
        {step.tip && <p className="text-[11.5px] text-[var(--accent-signal)] mt-2">{step.tip}</p>}
        {done && step.done && !step.manual && (
          <p className="flex items-center gap-1.5 text-[12px] text-[var(--accent-signal)] mt-2" data-testid="tour-done"><Check size={13} /> Done.{moving ? " Moving on…" : " Press Next when you are ready."}</p>
        )}
        <div className="flex items-center gap-2 mt-3 flex-wrap">
          <button onClick={() => go(index - 1)} disabled={index === 0} className="text-[11.5px] px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] disabled:opacity-40" data-testid="tour-back">Back</button>
          {step.assist && !done && (
            <button onClick={() => step.assist!.run()} className="text-[11.5px] px-2.5 py-1.5 rounded-md border border-[var(--accent-signal)]/50 text-[var(--accent-signal)] hover:bg-[var(--accent-signal)]/10" data-testid="tour-assist">{step.assist.label}</button>
          )}
          <div className="flex-1" />
          {step.link && (
            <a href={step.link.href} className="text-[11.5px] text-[var(--accent-signal)] hover:underline" data-testid="tour-link">{step.link.label}</a>
          )}
          {!isLast && <button onClick={() => stop()} className="text-[11.5px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]" data-testid="tour-skip">Skip</button>}
          <button
            onClick={next}
            disabled={needsAction}
            title={needsAction ? "Do the step above, or press the button to have it done for you" : undefined}
            className="text-[11.5px] font-medium px-3 py-1.5 rounded-md bg-[var(--accent-signal)] text-[var(--bg-void)] disabled:opacity-40"
            data-testid="tour-next"
          >
            {isLast ? "Finish" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}
