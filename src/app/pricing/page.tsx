"use client";

import { AdSlot } from "@/components/ads/AdSlot";
import { ThemeToggle } from "@/components/ThemeToggle";
import Link from "next/link";
import { RedeemCode } from "@/components/auth/RedeemCode";
import { FeedbackLink } from "@/components/FeedbackDialog";
import { useCallback, useEffect, useRef, useState } from "react";

interface PlanInfo {
  id: "free" | "pro";
  name: string;
  price: string;
  blurb: string;
  limits: { feature: string; label: string; limit: number }[];
}
interface Usage {
  plan: "free" | "pro";
  planUntil: number | null;
  canManageBilling: boolean;
  cancelAtPeriodEnd: boolean;
}

const fmtDate = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

export default function PricingPage() {
  const [plans, setPlans] = useState<PlanInfo[] | null>(null);
  const [payments, setPayments] = useState(true);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [accountsOff, setAccountsOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const polls = useRef(0);

  const loadUsage = useCallback(async () => {
    try {
      const res = await fetch("/api/usage", { cache: "no-store" });
      if (res.ok) {
        const u = (await res.json()) as Usage;
        setUsage(u);
        setSignedIn(true);
        return u;
      }
      const j = (await res.json().catch(() => null)) as { code?: string } | null;
      if (res.status === 401 && j?.code === "signin_required") setSignedIn(false);
      else setAccountsOff(true);
    } catch {
      setSignedIn(false);
    }
    return null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/plans");
        const j = (await res.json()) as { plans: PlanInfo[]; paymentsEnabled: boolean };
        if (!cancelled) {
          setPlans(j.plans);
          setPayments(j.paymentsEnabled);
        }
      } catch {
        if (!cancelled) setError("Couldn't load the plans. Refresh to try again.");
      }
      const u = await loadUsage();
      // Coming back from checkout: the payment provider tells us a moment later, so wait for it.
      if (!cancelled && new URLSearchParams(window.location.search).get("upgraded") === "1" && u?.plan !== "pro") {
        setConfirming(true);
        const tick = async () => {
          polls.current += 1;
          const next = await loadUsage();
          if (cancelled) return;
          if (next?.plan === "pro" || polls.current >= 12) setConfirming(false);
          else setTimeout(tick, 1500);
        };
        setTimeout(tick, 1500);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadUsage]);

  async function go(path: "checkout" | "portal") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/billing/${path}`, { method: "POST" });
      const j = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!res.ok || !j?.url) throw new Error(j?.error ?? "Something went wrong. Try again.");
      window.location.assign(j.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  }

  const upgraded = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("upgraded") === "1";
  const btnBase = "mt-5 w-full text-[13px] font-medium px-4 py-2.5 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed";

  function cta(p: PlanInfo) {
    const current = usage?.plan === p.id;
    if (accountsOff) return <p className="mt-5 text-[12px] text-[var(--text-tertiary)]">Accounts aren&apos;t enabled on this server.</p>;
    if (p.id === "free") {
      return current ? <div className={`${btnBase} text-center border border-[var(--border-hairline)] text-[var(--text-secondary)]`}>Your current plan</div> : <Link href="/" className={`${btnBase} block text-center border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]`}>Open the builder</Link>;
    }
    if (signedIn === false) return <Link href="/" className={`${btnBase} block text-center bg-[var(--accent-avax)] text-white hover:opacity-90`}>Sign in to upgrade</Link>;
    if (current) {
      return (
        <div>
          <div className={`${btnBase} text-center border border-[var(--accent-signal)]/50 text-[var(--accent-signal)]`} data-testid="pricing-current">
            Your current plan{usage?.planUntil ? (usage.cancelAtPeriodEnd ? `, ends ${fmtDate(usage.planUntil)}` : `, renews around ${fmtDate(usage.planUntil)}`) : ""}
          </div>
          {usage?.canManageBilling && (
            <button type="button" disabled={busy} onClick={() => void go("portal")} className="mt-2 w-full text-[12px] text-[var(--text-secondary)] underline hover:text-[var(--text-primary)] disabled:opacity-50">
              Manage billing
            </button>
          )}
        </div>
      );
    }
    return (
      <button type="button" disabled={busy || !payments || signedIn === null} onClick={() => void go("checkout")} className={`${btnBase} bg-[var(--accent-avax)] text-white hover:opacity-90`} data-testid="pricing-upgrade">
        {!payments ? "Payments aren’t switched on yet" : busy ? "Opening checkout…" : "Upgrade to Pro"}
      </button>
    );
  }

  return (
    <main className="min-h-dvh bg-[var(--bg-void)] text-[var(--text-primary)] px-4 py-8 sm:py-12">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" className="text-[12px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline">
            Back to the builder
          </Link>
          <span className="flex items-center gap-3">
            <FeedbackLink className="text-[12px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline" />
            <ThemeToggle />
          </span>
        </div>
        <h1 className="mt-4 text-[26px] sm:text-[30px] font-semibold tracking-tight">Plans</h1>
        <p className="mt-2 text-[14px] text-[var(--text-secondary)] max-w-xl leading-relaxed">The canvas, code view, imports and saved flows are free for everyone. Plans set how much of the compile, AI and Solana lookup features you get each month.</p>

        {(confirming || (upgraded && usage?.plan === "pro")) && (
          <p role="status" data-testid="pricing-status" className="mt-5 rounded-lg border border-[var(--accent-signal)]/40 bg-[var(--accent-signal)]/10 px-4 py-3 text-[13px] text-[var(--text-primary)]">
            {usage?.plan === "pro" ? "Thanks! You're on Pro now." : "Thanks! Confirming your payment…"}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-5 text-[13px] text-[var(--danger-text)]">
            {error}
          </p>
        )}

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {(plans ?? []).map((p) => (
            <section key={p.id} aria-label={`${p.name} plan`} data-testid={`plan-${p.id}`} className={`rounded-2xl border bg-[var(--bg-surface)] p-5 flex flex-col ${p.id === "pro" ? "border-[var(--border-strong)]" : "border-[var(--border-hairline)]"}`}>
              <h2 className="text-[15px] font-semibold">{p.name}</h2>
              <div className="mt-1 text-[24px] font-semibold tracking-tight">{p.price}</div>
              <p className="mt-1.5 text-[12.5px] text-[var(--text-secondary)] leading-snug">{p.blurb}</p>
              <ul className="mt-4 space-y-1.5 text-[12.5px] flex-1">
                {p.limits.map((l) => (
                  <li key={l.feature} className="flex justify-between gap-3">
                    <span className="text-[var(--text-secondary)]">{l.label}</span>
                    <span className="font-mono text-[var(--text-primary)]">{l.limit.toLocaleString()}</span>
                  </li>
                ))}
              </ul>
              {cta(p)}
            </section>
          ))}
          {!plans && !error && <p className="text-[13px] text-[var(--text-tertiary)]">Loading…</p>}
        </div>

        {signedIn && !accountsOff && <RedeemCode onRedeemed={() => void loadUsage()} />}

        <ul className="mt-6 space-y-1 text-[11.5px] text-[var(--text-tertiary)] leading-snug">
          <li>Limits are per month and reset on the 1st (UTC). Unused calls don&apos;t roll over.</li>
          <li>Only successful calls count. A request that fails or is rejected is free.</li>
          <li>Sending Solana transactions from the Deploy tab isn&apos;t limited.</li>
          <li>Pro is a monthly subscription you can cancel any time from Manage billing. Cancelling keeps Pro until the end of the period you paid for.</li>
        </ul>
        <AdSlot placement="pricing" className="mt-8" />
      </div>
    </main>
  );
}
