"use client";

import { ThemeToggle } from "@/components/ThemeToggle";
import { useEffect, useState } from "react";
import { connectSolana, detectSolanaWallet } from "@/lib/solana-wallet";
import { useAuthStore, familyOf, isEmailAccount } from "@/lib/auth-store";
import { WalletChooser } from "./WalletChooser";
import { SolanaDashboard } from "./SolanaDashboard";

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative min-h-dvh flex items-center justify-center p-4 bg-[var(--bg-void)]">
      <ThemeToggle className="absolute top-3 right-3" />
      {children}
    </main>
  );
}

/** Without accounts there is no sign-in, so the Solana page asks which wallet to look at. */
function SolanaAnonymous() {
  const chooseFamily = useAuthStore((s) => s.chooseFamily);
  const [address, setAddress] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [wallet, setWallet] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setWallet(detectSolanaWallet()?.name ?? null), 300);
    return () => clearTimeout(t);
  }, []);

  if (address) return <SolanaDashboard address={address} anonymous onChangeAddress={() => setAddress(null)} />;

  const valid = (a: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);

  async function connect() {
    setError(null);
    const w = detectSolanaWallet();
    if (!w) return setError("No Solana wallet found. Paste an address instead.");
    try {
      setAddress(await connectSolana(w));
    } catch (e) {
      setError(/reject|denied|cancel/i.test(String((e as Error)?.message)) ? "Connection cancelled." : "Couldn't connect to the wallet.");
    }
  }

  return (
    <Screen>
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-[0_24px_64px_-12px_var(--shadow-pop)]">
        <h1 className="text-[18px] font-semibold text-[var(--text-primary)]">Solana tools</h1>
        <p className="text-[12.5px] text-[var(--text-secondary)] mt-2 leading-snug">
          Check a wallet&apos;s balance and priority fees, and see what a program deploy will cost. Connecting only reads your address; it can&apos;t move funds.
        </p>
        <button
          onClick={() => void connect()}
          disabled={!wallet}
          className="mt-4 w-full text-[13px] font-medium px-4 py-2.5 rounded-lg bg-[var(--accent-avax)] text-white hover:bg-[var(--accent-avax)]/85 disabled:opacity-50"
        >
          {wallet ? `Connect ${wallet}` : "No Solana wallet detected"}
        </button>
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            const a = text.trim();
            if (!valid(a)) return setError("That doesn't look like a Solana address.");
            setError(null);
            setAddress(a);
          }}
        >
          <label className="text-[11px] text-[var(--text-secondary)]">
            Or paste any Solana address
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              autoCapitalize="off"
              className="mt-1 block w-full font-mono bg-[var(--bg-base)] border border-[var(--border-hairline)] rounded px-2 py-1.5 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
            />
          </label>
          <button type="submit" className="mt-2 text-[12px] font-medium px-3 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]">
            Look up
          </button>
        </form>
        {error && (
          <p role="alert" className="mt-3 text-[12px] text-[var(--danger-text)]">
            {error}
          </p>
        )}
        <button onClick={() => chooseFamily(null)} className="mt-5 text-[12px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline">
          Use EVM instead
        </button>
      </div>
    </Screen>
  );
}

/**
 * The start screen. Nothing else is shown until the user has chosen EVM or Solana and, when the server has
 * accounts enabled, signed in with a wallet of that type.
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const ready = useAuthStore((s) => s.ready);
  const configured = useAuthStore((s) => s.configured);
  const address = useAuthStore((s) => s.address);
  const chosen = useAuthStore((s) => s.chosenFamily);
  const init = useAuthStore((s) => s.init);

  useEffect(() => {
    void init();
  }, [init]);

  if (!ready) {
    return (
      <Screen>
        <p role="status" className="text-[12px] text-[var(--text-tertiary)]">
          Loading…
        </p>
      </Screen>
    );
  }

  const family = configured ? familyOf(address) ?? (isEmailAccount(address) ? chosen : null) : chosen;
  if (!family) {
    return (
      <Screen>
        <WalletChooser />
      </Screen>
    );
  }
  return <>{children}</>;
}

/** The Solana wallet and cost tools: signed in with accounts, or a connected/pasted address without them. */
export function SolanaWalletTools() {
  const configured = useAuthStore((s) => s.configured);
  const address = useAuthStore((s) => s.address);
  return configured && address?.startsWith("sol:") ? <SolanaDashboard address={address.slice(4)} /> : <SolanaAnonymous />;
}
