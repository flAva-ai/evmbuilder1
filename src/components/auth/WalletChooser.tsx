"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useAuthStore, isEmailAccount, displayAddress, type WalletFamily } from "@/lib/auth-store";
import { useChainsVersion } from "@/lib/site-store";
import { useWalletStore } from "@/lib/wallet-store";
import { chainFamilies } from "@/lib/chains";
import { detectSolanaWallet } from "@/lib/solana-wallet";

function EvmGlyph() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M12 2 5.5 12.2 12 16l6.5-3.8L12 2Z" fill="currentColor" opacity=".85" />
      <path d="m5.5 13.6 6.5 8.4 6.5-8.4-6.5 3.8-6.5-3.8Z" fill="currentColor" opacity=".55" />
    </svg>
  );
}
function SolGlyph() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M6 16.5h13.2l-2.2 2.2H3.8L6 16.5Z" fill="currentColor" />
      <path d="M6 5.3h13.2L17 7.5H3.8L6 5.3Z" fill="currentColor" />
      <path d="M17 10.9H3.8L6 8.7h13.2L17 10.9Z" fill="currentColor" opacity=".7" />
      <path d="M6 13.9h13.2L17 16.1H3.8L6 13.9Z" fill="currentColor" opacity=".7" />
    </svg>
  );
}

/**
 * The start screen's content: pick EVM or Solana, then (for EVM) the chain to start on, then sign in.
 * When the server has no accounts set up there is nothing to sign in to, so the choice is just remembered.
 */
export function WalletChooser() {
  useChainsVersion(); // re-render when the admin's chain switches arrive
  const configured = useAuthStore((s) => s.configured);
  const address = useAuthStore((s) => s.address);
  const emailSignIn = useAuthStore((s) => s.emailSignIn);
  const emailStart = useAuthStore((s) => s.emailStart);
  const busy = useAuthStore((s) => s.busy);
  const error = useAuthStore((s) => s.error);
  const signIn = useAuthStore((s) => s.signIn);
  const chooseFamily = useAuthStore((s) => s.chooseFamily);
  const setNetwork = useWalletStore((s) => s.setNetwork);

  const [family, setFamily] = useState<WalletFamily>("evm");
  const [chainFamily, setChainFamily] = useState("avalanche");
  const [testnet, setTestnet] = useState(true);
  const [solName, setSolName] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<{ to: string; devLink?: string } | null>(null);
  // Signed in by email (maybe on another device) but no chain type chosen yet: just ask for the chain type.
  const emailUser = configured && isEmailAccount(address);

  useEffect(() => {
    // Wallet extensions inject a moment after load, so look again after mount.
    const t = setTimeout(() => setSolName(detectSolanaWallet()?.name ?? null), 300);
    return () => clearTimeout(t);
  }, []);

  const families = chainFamilies();
  const picked = families.find((f) => f.family === chainFamily) ?? families[0];
  const chosen = testnet ? picked.testnet : picked.mainnet;

  function go() {
    if (family === "evm") setNetwork(chosen.key);
    if (configured && !emailUser) void signIn(family);
    else chooseFamily(family);
  }

  async function sendLink() {
    // Remember the chain type now: the link may open in this same browser tab later.
    if (family === "evm") setNetwork(chosen.key);
    chooseFamily(family);
    const r = await emailStart(email);
    if (r.ok) setSent({ to: email.trim(), devLink: r.devLink });
  }

  const card = (active: boolean) =>
    `flex-1 flex flex-col items-start justify-start text-left rounded-xl border p-4 transition-colors ${
      active ? "border-[var(--accent-avax)] bg-[var(--bg-raised)]" : "border-[var(--border-hairline)] hover:border-[var(--border-strong)]"
    }`;

  const needsWallet = configured && !emailUser && family === "solana" && !solName;
  const cta = busy
    ? "Check your wallet…"
    : emailUser
      ? family === "solana"
        ? "Continue with Solana"
        : "Continue with EVM"
      : !configured
      ? family === "solana"
        ? "Continue with Solana"
        : "Continue with EVM"
      : family === "solana"
        ? "Sign in with Solana wallet"
        : "Sign in with EVM wallet";

  return (
    <div className="w-full max-w-lg rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[0_24px_64px_-12px_var(--shadow-pop)]">
      <div className="p-6 pb-3">
        <h1 className="text-[20px] font-semibold text-[var(--text-primary)]">Welcome to Flava</h1>
        <p className="text-[12.5px] text-[var(--text-tertiary)] mt-1.5 leading-snug">
          Build smart contracts visually. First choose the kind of blockchain you build on.
        </p>
      </div>

      <div className="px-6 pb-2">
        <div role="radiogroup" aria-label="Blockchain type" className="flex flex-col sm:flex-row gap-2.5">
          <button role="radio" aria-checked={family === "evm"} onClick={() => setFamily("evm")} className={card(family === "evm")}>
            <div className="flex items-center gap-2 text-[var(--text-primary)]">
              <EvmGlyph />
              <span className="text-[14px] font-semibold">EVM</span>
            </div>
            <p className="text-[11.5px] text-[var(--text-tertiary)] mt-1.5 leading-snug">
              Avalanche, Ethereum, Base, Arbitrum, Optimism, Polygon, BNB. MetaMask, Core, Rabby.
            </p>
          </button>
          <button role="radio" aria-checked={family === "solana"} onClick={() => setFamily("solana")} className={card(family === "solana")}>
            <div className="flex items-center gap-2 text-[var(--text-primary)]">
              <SolGlyph />
              <span className="text-[14px] font-semibold">Solana</span>
            </div>
            <p className="text-[11.5px] text-[var(--text-tertiary)] mt-1.5 leading-snug">Phantom, Solflare, Backpack. Balances, fees and deploy costs.</p>
          </button>
        </div>

        {family === "evm" ? (
          <div className="mt-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-tertiary)]">Start on</span>
              <div role="radiogroup" aria-label="Network type" className="inline-flex rounded-md border border-[var(--border-hairline)] p-0.5 bg-[var(--bg-raised)]">
                {[true, false].map((t) => (
                  <button
                    key={String(t)}
                    role="radio"
                    aria-checked={testnet === t}
                    onClick={() => setTestnet(t)}
                    className={`text-[11px] font-medium px-2.5 py-1 rounded ${testnet === t ? "bg-[var(--bg-void)] text-[var(--text-primary)]" : "text-[var(--text-tertiary)]"}`}
                  >
                    {t ? "Testnet" : "Mainnet"}
                  </button>
                ))}
              </div>
            </div>
            <div role="radiogroup" aria-label="EVM chain" className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {families.map((f) => (
                <button
                  key={f.family}
                  role="radio"
                  aria-checked={chainFamily === f.family}
                  onClick={() => setChainFamily(f.family)}
                  className={`text-[12px] font-medium px-2 py-2 rounded-lg border transition-colors ${
                    chainFamily === f.family
                      ? "border-[var(--accent-avax)] bg-[var(--bg-raised)] text-[var(--text-primary)]"
                      : "border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-[var(--text-tertiary)] mt-2 leading-snug">
              Deploys start on <span className="text-[var(--text-secondary)]">{chosen.label}</span>
              {chosen.mainnet ? " (real funds)" : ""}. You can switch chains any time in the Deploy tab.
            </p>
          </div>
        ) : (
          <div className="mt-4 text-[12px] text-[var(--text-secondary)] leading-snug">
            {configured &&
              !emailUser &&
              (solName ? (
                <p>
                  Detected <span className="text-[var(--text-primary)] font-medium">{solName}</span>. Signing in proves you own the address and can&apos;t move funds.
                </p>
              ) : (
                <p role="status">No Solana wallet detected in this browser. Install Phantom or Solflare, then reload.</p>
              ))}
            <p className="text-[11px] text-[var(--text-tertiary)] mt-2">
              Check balances and priority fees, and see what a program deploy will cost on devnet and testnet (and mainnet when Helius is available).
            </p>
          </div>
        )}

        {error && (
          <p role="alert" className="mt-3 text-[12px] text-[var(--danger-text)]">
            {error}
          </p>
        )}
      </div>

      <div className="p-6 pt-4">
        {emailUser && (
          <p className="text-[12px] text-[var(--text-secondary)] mb-3 text-center" data-testid="email-user">
            Signed in as <span className="text-[var(--text-primary)] font-medium">{displayAddress(address!)}</span>
          </p>
        )}
        <button
          onClick={go}
          disabled={busy || needsWallet}
          className="w-full flex items-center justify-center gap-2 text-[13px] font-medium px-4 py-2.5 rounded-lg bg-[var(--accent-avax)] text-white hover:bg-[var(--accent-avax)]/85 disabled:opacity-50"
        >
          {busy && <Loader2 size={14} className="animate-spin" />}
          {cta}
        </button>
        {configured && emailSignIn && !emailUser && (
          <div className="mt-5 pt-4 border-t border-[var(--border-hairline)]" data-testid="email-signin">
            <p className="text-[12px] font-medium text-[var(--text-primary)]">No wallet yet? Sign in with your email</p>
            <p className="text-[11px] text-[var(--text-tertiary)] mt-1 leading-snug">
              Build, read the generated code and take the tour with just an email. Connect or create a wallet later, only when you&apos;re ready to deploy.{" "}
              <a href="/guide#wallet" className="underline hover:text-[var(--text-primary)]">How do I get a wallet?</a>
            </p>
            {sent ? (
              <div role="status" className="mt-2.5 text-[12px] text-[var(--text-secondary)]" data-testid="email-sent">
                Check <span className="text-[var(--text-primary)]">{sent.to}</span> for a sign-in link. It works once and expires in 10 minutes.{" "}
                {sent.devLink && (
                  <a href={sent.devLink} className="underline text-[var(--accent-signal)]" data-testid="email-dev-link">
                    (local dev: open the link)
                  </a>
                )}
                <button onClick={() => setSent(null)} className="ml-1 underline text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
                  Use a different email
                </button>
              </div>
            ) : (
              <form
                className="mt-2.5 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendLink();
                }}
              >
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  placeholder="you@example.com"
                  aria-label="Email address"
                  data-testid="email-input"
                  className="flex-1 min-w-0 bg-[var(--bg-base)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-[13px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                />
                <button type="submit" disabled={busy || !email.trim()} data-testid="email-send" className="text-[12.5px] font-medium px-3 py-2 rounded-lg border border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-raised)] disabled:opacity-50">
                  Email me a link
                </button>
              </form>
            )}
          </div>
        )}
        <p className="text-[10.5px] text-[var(--text-tertiary)] mt-2.5 text-center">
          {configured ? "A free signature proves you own the wallet. No transaction, no fee." : "Accounts aren't enabled on this server, so nothing is stored about you."}
        </p>
      </div>
    </div>
  );
}
