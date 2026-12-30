"use client";

import { useEffect, useRef, useState } from "react";
import { useAuthStore, useWalletFamily } from "@/lib/auth-store";

export const FEEDBACK_EVENT = "afb:feedback";
const KINDS = [
  ["bug", "Something's broken"],
  ["idea", "An idea"],
  ["question", "A question"],
  ["praise", "Something I liked"],
] as const;
type Kind = (typeof KINDS)[number][0];
const MAX = 2000;

/** Opens the feedback form from anywhere. */
export const openFeedback = () => window.dispatchEvent(new Event(FEEDBACK_EVENT));

/** A small button (or link-styled text) that opens the form. Hidden when the server has no database to store messages in. */
export function FeedbackLink({ className, label = "Feedback" }: { className?: string; label?: string }) {
  const init = useAuthStore((s) => s.init);
  const configured = useAuthStore((s) => s.configured);
  useEffect(() => {
    void init();
  }, [init]);
  if (!configured) return null;
  return (
    <button type="button" onClick={openFeedback} data-testid="feedback-open" className={className}>
      {label}
    </button>
  );
}

/** The feedback form. Mounted once in the layout; works signed in or out. */
export function FeedbackDialog() {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("idea");
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [website, setWebsite] = useState(""); // honeypot
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const address = useAuthStore((s) => s.address);
  const family = useWalletFamily();
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const on = () => {
      setSent(false);
      setError(null);
      setOpen(true);
    };
    window.addEventListener(FEEDBACK_EVENT, on);
    return () => window.removeEventListener(FEEDBACK_EVENT, on);
  }, []);
  useEffect(() => {
    if (!open) return;
    // People who signed in by email have already told us where to reach them.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (address?.startsWith("mail:")) setContact((c) => c || address.slice(5));
    area.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, address]);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, message, contact, website, page: window.location.pathname, family }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't send that. Try again in a moment.");
      setSent(true);
      setMessage("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send that.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div role="dialog" aria-modal="true" aria-labelledby="fb-title" data-testid="feedback-dialog" className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 shadow-[0_24px_60px_-12px_var(--shadow-pop)]">
        <div className="flex items-start justify-between gap-3">
          <h2 id="fb-title" className="text-[15px] font-semibold text-[var(--text-primary)]">
            Send feedback
          </h2>
          <button onClick={() => setOpen(false)} aria-label="Close" data-testid="feedback-close" className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)] text-[18px] leading-none">
            ×
          </button>
        </div>
        {sent ? (
          <div role="status" data-testid="feedback-thanks" className="py-6 text-center">
            <p className="text-[14px] text-[var(--text-primary)] font-medium">Thank you, that reached us.</p>
            <p className="text-[12.5px] text-[var(--text-secondary)] mt-1">We read every message.</p>
            <button onClick={() => setOpen(false)} className="mt-4 text-[12.5px] font-medium px-3 py-1.5 rounded-md border border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-raised)]">
              Close
            </button>
          </div>
        ) : (
          <form
            className="mt-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <div role="radiogroup" aria-label="Kind of feedback" className="flex flex-wrap gap-1.5">
              {KINDS.map(([k, label]) => (
                <button key={k} type="button" role="radio" aria-checked={kind === k} data-testid={`feedback-kind-${k}`} onClick={() => setKind(k)} className={`text-[12px] px-2.5 py-1 rounded-full border ${kind === k ? "border-[var(--accent-avax)] text-[var(--text-primary)] bg-[var(--accent-avax)]/10" : "border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
                  {label}
                </button>
              ))}
            </div>
            <label className="block mt-3 text-[12px] text-[var(--text-secondary)]">
              {kind === "bug" ? "What happened, and what did you expect?" : kind === "question" ? "What would you like to know?" : "Your message"}
              <textarea ref={area} data-testid="feedback-message" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={MAX} rows={5} required className="block w-full mt-1 resize-y bg-[var(--bg-base)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-[13px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]" />
            </label>
            <p className="text-right text-[10.5px] text-[var(--text-tertiary)]">
              {message.length} / {MAX}
            </p>
            <label className="block mt-1 text-[12px] text-[var(--text-secondary)]">
              Email, if you&apos;d like a reply (optional)
              <input type="email" data-testid="feedback-contact" value={contact} onChange={(e) => setContact(e.target.value)} autoComplete="email" className="block w-full mt-1 bg-[var(--bg-base)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-[13px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]" />
            </label>
            {/* Honeypot: hidden from people and screen readers, tempting to bots. */}
            <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} name="website" className="absolute -left-[9999px] h-0 w-0 opacity-0" />
            <p className="mt-2 text-[10.5px] text-[var(--text-tertiary)] leading-snug">We also save the page you&apos;re on and your browser type to help us reproduce problems. Never paste a private key or recovery phrase here.</p>
            {error && (
              <p role="alert" data-testid="feedback-error" className="mt-2 text-[12px] text-[var(--danger-text)]">
                {error}
              </p>
            )}
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="text-[12.5px] px-3 py-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                Cancel
              </button>
              <button type="submit" disabled={busy || message.trim().length < 5} data-testid="feedback-send" className="text-[12.5px] font-medium px-3.5 py-1.5 rounded-md bg-[var(--accent-avax)] text-white hover:opacity-90 disabled:opacity-50">
                {busy ? "Sending…" : "Send"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
