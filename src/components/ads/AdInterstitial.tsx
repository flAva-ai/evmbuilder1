"use client";

import { useEffect, useRef, useState } from "react";
import { ACTION_EVENT } from "@/lib/ad-events";
import { fetchAd, HouseCard, type ServedAd } from "./AdSlot";

const KEY = "afb.ad.inter.v1";
/** Anything on screen that means "don't interrupt": another window, the tour, or the deploy panel. */
const NO_INTERRUPT = '[role="dialog"], [data-testid="tour"], [data-tour="deploy-panel"]';
/** No pop-up until the person has finished this many actions: first impressions shouldn't be an ad. */
const FIRST_AFTER = 2;

type House = Extract<ServedAd, { kind: "house" }>;

/**
 * A closable sponsored card shown after some actions finish, for people without Pro. It only ever shows your own
 * ads (Google doesn't allow its ads in our pop-ups), at most once per interval and a few times per visit, and never
 * on top of another dialog, the tour, or anything to do with signing or deploying.
 */
export function AdInterstitial() {
  const [ad, setAd] = useState<House | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    async function on(e: Event) {
      const count = (e as CustomEvent<{ count: number }>).detail?.count ?? 0;
      if (busy.current || count < FIRST_AFTER) return;
      if (document.querySelector(NO_INTERRUPT)) return;
      busy.current = true;
      try {
        let st = { shown: 0, last: 0 };
        try {
          st = { ...st, ...(JSON.parse(window.sessionStorage.getItem(KEY) ?? "{}") as typeof st) };
        } catch {
          /* storage blocked: be conservative */
          return;
        }
        const a = await fetchAd("interstitial");
        if (a.kind !== "house" || !a.caps) return;
        if (st.shown >= a.caps.maxPerSession || Date.now() - st.last < a.caps.minMinutesBetween * 60_000) return;
        if (document.querySelector(NO_INTERRUPT)) return;
        try {
          window.sessionStorage.setItem(KEY, JSON.stringify({ shown: st.shown + 1, last: Date.now() }));
        } catch {
          return;
        }
        setAd(a);
      } finally {
        busy.current = false;
      }
    }
    window.addEventListener(ACTION_EVENT, on);
    return () => window.removeEventListener(ACTION_EVENT, on);
  }, []);

  useEffect(() => {
    if (!ad) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAd(null);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [ad]);

  if (!ad) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && setAd(null)}>
      <div role="dialog" aria-modal="true" aria-label="Sponsored" data-testid="ad-interstitial" className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 shadow-[0_24px_60px_-12px_var(--shadow-pop)]">
        <div className="flex items-center justify-between mb-2 text-[10.5px] uppercase tracking-wide text-[var(--text-tertiary)]">
          <span>Sponsored</span>
          <button onClick={() => setAd(null)} data-testid="ad-close" className="text-[13px] normal-case tracking-normal px-2 py-0.5 rounded border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-raised)]">
            Close ✕
          </button>
        </div>
        <HouseCard ad={ad.ad} />
        <p className="mt-3 text-[11px] text-[var(--text-tertiary)]">
          <a href="/pricing" className="underline">Remove ads with Pro</a>
        </p>
      </div>
    </div>
  );
}
