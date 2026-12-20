"use client";

/* Browser side of the analytics: reports page views and deployments. Failures are ignored on purpose. */

const KEY = "afb.vid";

function visitorId(): string {
  try {
    const have = localStorage.getItem(KEY);
    if (have && /^[A-Za-z0-9-]{8,64}$/.test(have)) return have;
    const id = crypto.randomUUID();
    localStorage.setItem(KEY, id);
    return id;
  } catch {
    return crypto.randomUUID(); // storage blocked: counts as a new visitor each page
  }
}

function currentFamily(): "evm" | "solana" | null {
  try {
    const f = localStorage.getItem("afb.family.v1");
    return f === "evm" || f === "solana" ? f : null;
  } catch {
    return null;
  }
}

const optedOut = () => typeof navigator !== "undefined" && (navigator.doNotTrack === "1" || (navigator as unknown as { globalPrivacyControl?: boolean }).globalPrivacyControl === true);

function send(payload: Record<string, unknown>) {
  if (typeof window === "undefined" || optedOut()) return;
  try {
    const body = JSON.stringify({ visitor: visitorId(), ...payload });
    if (navigator.sendBeacon?.("/api/analytics/event", new Blob([body], { type: "application/json" }))) return;
    void fetch("/api/analytics/event", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
  } catch {
    /* never let tracking break the app */
  }
}

export const trackPageview = (path: string) => send({ kind: "pageview", path, referrer: document.referrer, family: currentFamily() });

export const trackDeploy = (d: { family: "evm" | "solana"; network: string; ok: boolean; ref?: string | null; label?: string | null }) =>
  send({ kind: "deploy", family: d.family, network: d.network, ok: d.ok, ref: d.ref ?? undefined, label: d.label ?? undefined });
