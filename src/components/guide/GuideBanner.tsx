"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { X } from "lucide-react";

const KEY = "afb.guide.banner.v1";

/** A one-line welcome for first visits. Dismissed for good once closed or followed. */
export function GuideBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      try { setShow(window.localStorage.getItem(KEY) !== "1"); } catch { setShow(false); }
    }, 0);
    return () => clearTimeout(t);
  }, []);
  if (!show) return null;
  const close = () => {
    setShow(false);
    try { window.localStorage.setItem(KEY, "1"); } catch { /* storage blocked */ }
  };
  return (
    <div className="shrink-0 flex items-center gap-3 px-4 py-1.5 text-[12px] bg-[var(--bg-raised)] border-b border-[var(--border-hairline)]" role="region" aria-label="Welcome" data-testid="guide-banner">
      <span className="text-[var(--text-secondary)]">New here? A short walkthrough covers every tool, step by step.</span>
      <Link href="/guide" onClick={close} className="text-[var(--accent-signal)] hover:underline font-medium" data-testid="guide-banner-link">Open the guide</Link>
      <div className="flex-1" />
      <button onClick={close} aria-label="Dismiss" className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]" data-testid="guide-banner-close"><X size={13} /></button>
    </div>
  );
}
