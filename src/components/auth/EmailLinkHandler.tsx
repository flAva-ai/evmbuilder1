"use client";

import { useEffect, useRef, useState } from "react";
import { useAuthStore } from "@/lib/auth-store";

/** Handles `/?signin=<token>` from an emailed link: spends the token, signs in, and tidies the address bar. */
export function EmailLinkHandler() {
  const init = useAuthStore((s) => s.init);
  const emailVerify = useAuthStore((s) => s.emailVerify);
  const [state, setState] = useState<"idle" | "working" | "failed">("idle");
  const [message, setMessage] = useState("");
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    const url = new URL(window.location.href);
    const token = url.searchParams.get("signin");
    if (!token) return;
    ran.current = true;
    // Remove it straight away so it isn't kept in history, bookmarks or a copied address.
    url.searchParams.delete("signin");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState("working");
    void (async () => {
      await init();
      const ok = await emailVerify(token);
      if (ok) setState("idle");
      else {
        setMessage(useAuthStore.getState().error ?? "That sign-in link didn't work.");
        setState("failed");
      }
    })();
  }, [init, emailVerify]);

  if (state === "idle") return null;
  return (
    <div className="fixed inset-x-0 top-3 z-[100] flex justify-center px-3 pointer-events-none">
      <div role="status" data-testid="email-link-status" className="pointer-events-auto max-w-md rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-3 text-[13px] text-[var(--text-primary)] shadow-[0_12px_32px_-8px_var(--shadow-pop)]">
        {state === "working" ? (
          "Signing you in…"
        ) : (
          <>
            <p className="text-[var(--danger-text)]">{message}</p>
            <button onClick={() => setState("idle")} className="mt-1.5 text-[12px] underline text-[var(--text-secondary)]">
              Dismiss
            </button>
          </>
        )}
      </div>
    </div>
  );
}
