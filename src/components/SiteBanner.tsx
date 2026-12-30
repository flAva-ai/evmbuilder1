"use client";

import { useEffect } from "react";
import { useSiteStore } from "@/lib/site-store";

/** The admin's announcement and maintenance notice, shown above every page. */
export function SiteBanner() {
  const { banner, bannerLevel, maintenance, load } = useSiteStore();
  useEffect(() => {
    void load();
  }, [load]);
  const text = [maintenance ? "Flava is in maintenance mode. Only admins can use the server features right now." : "", banner].filter(Boolean);
  if (!text.length) return null;
  const warn = maintenance || bannerLevel === "warning";
  return (
    <div role="status" data-testid="site-banner" className={`w-full px-4 py-2 text-center text-[12.5px] leading-snug border-b ${warn ? "bg-amber-500/15 border-amber-500/40 text-[var(--text-primary)]" : "bg-[var(--bg-raised)] border-[var(--border-hairline)] text-[var(--text-primary)]"}`}>
      {text.map((t, i) => (
        <p key={i}>{t}</p>
      ))}
    </div>
  );
}
