"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { trackPageview } from "@/lib/analytics";

/** Counts one page view per page the visitor opens. */
export function PageviewTracker() {
  const path = usePathname();
  useEffect(() => {
    trackPageview(path);
  }, [path]);
  return null;
}
