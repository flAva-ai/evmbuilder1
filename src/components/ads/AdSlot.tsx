"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ACTION_EVENT, actionsDone } from "@/lib/ad-events";

type Placement = "after-action" | "dashboard" | "guide" | "pricing" | "interstitial";
export type ServedAd =
  | { kind: "none" }
  | { kind: "house"; ad: { id: string; title: string; body: string; cta: string; imageUrl: string | null }; caps?: { minMinutesBetween: number; maxPerSession: number } }
  | { kind: "google"; publisherId: string; slotId: string };

export async function fetchAd(placement: Placement): Promise<ServedAd> {
  try {
    const res = await fetch(`/api/ads?placement=${placement}`, { cache: "no-store" });
    return res.ok ? ((await res.json()) as ServedAd) : { kind: "none" };
  } catch {
    return { kind: "none" };
  }
}

let adsenseFor: string | null = null;
/** Loads Google's ad script once, and only after the server has said Google ads are allowed for this visitor. */
function loadAdsense(publisherId: string) {
  if (adsenseFor === publisherId) return;
  adsenseFor = publisherId;
  const s = document.createElement("script");
  s.async = true;
  s.crossOrigin = "anonymous";
  s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(publisherId)}`;
  document.head.appendChild(s);
}

/** Counts one view when at least half the ad is on screen. */
export function useViewOnce(id: string | null) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!id || !el) return;
    const send = () => void fetch("/api/ads/event", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => undefined);
    if (typeof IntersectionObserver === "undefined") return send();
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        send();
      }
    }, { threshold: 0.5 });
    io.observe(el);
    return () => io.disconnect();
  }, [id]);
  return ref;
}

export function HouseCard({ ad, compact = false }: { ad: Extract<ServedAd, { kind: "house" }>["ad"]; compact?: boolean }) {
  const ref = useViewOnce(ad.id);
  return (
    <div ref={ref} data-testid="ad-house" className="flex gap-3 items-start">
      {ad.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={ad.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className={`${compact ? "h-14 w-14" : "h-16 w-16"} rounded-md object-cover shrink-0 bg-[var(--bg-raised)]`} />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium text-[var(--text-primary)] break-words">{ad.title}</p>
        {ad.body && <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 break-words">{ad.body}</p>}
        <a href={`/api/ads/click/${ad.id}`} target="_blank" rel="noopener noreferrer sponsored" data-testid="ad-cta" className="inline-block mt-1.5 text-[12px] font-medium px-2.5 py-1 rounded-md border border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-raised)]">
          {ad.cta}
        </a>
      </div>
    </div>
  );
}

function GoogleUnit({ publisherId, slotId }: { publisherId: string; slotId: string }) {
  const pushed = useRef(false);
  useEffect(() => {
    if (pushed.current) return;
    pushed.current = true;
    loadAdsense(publisherId);
    try {
      const w = window as unknown as { adsbygoogle?: unknown[] };
      (w.adsbygoogle = w.adsbygoogle || []).push({});
    } catch {
      /* a blocked or failed ad is fine */
    }
  }, [publisherId, slotId]);
  return <ins className="adsbygoogle" style={{ display: "block" }} data-ad-client={publisherId} data-ad-slot={slotId} data-ad-format="auto" data-full-width-responsive="true" data-testid="ad-google" />;
}

/**
 * An ad place for people without Pro. Renders nothing unless the server says there is an ad. Every ad is labelled.
 * With `afterAction`, it stays hidden until something the person ran has finished.
 */
export function AdSlot({ placement, afterAction = false, className = "" }: { placement: Placement; afterAction?: boolean; className?: string }) {
  const [ready, setReady] = useState(!afterAction);
  const [ad, setAd] = useState<ServedAd>({ kind: "none" });
  useEffect(() => {
    if (!afterAction) return;
    const go = () => setReady(true);
    if (actionsDone() > 0) go();
    window.addEventListener(ACTION_EVENT, go);
    return () => window.removeEventListener(ACTION_EVENT, go);
  }, [afterAction]);
  useEffect(() => {
    if (!ready) return;
    let live = true;
    void fetchAd(placement).then((a) => live && setAd(a));
    return () => {
      live = false;
    };
  }, [ready, placement]);
  if (ad.kind === "none") return null;
  return (
    <aside aria-label="Advertisement" data-testid={`ad-slot-${placement}`} className={`rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 ${className}`}>
      <div className="flex items-center justify-between mb-1.5 text-[10.5px] uppercase tracking-wide text-[var(--text-tertiary)]">
        <span>{ad.kind === "google" ? "Advertisement" : "Sponsored"}</span>
        <Link href="/pricing" className="normal-case tracking-normal underline hover:text-[var(--text-primary)]" data-testid="ad-remove">
          Remove ads with Pro
        </Link>
      </div>
      {ad.kind === "house" ? <HouseCard ad={ad.ad} /> : <GoogleUnit publisherId={ad.publisherId} slotId={ad.slotId} />}
    </aside>
  );
}
