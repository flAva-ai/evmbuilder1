import { stringToHex } from "viem";
import { create } from "zustand";
import { setRepository } from "@/lib/flow-persistence";
import { RemoteFlowRepository } from "@/lib/remote-flow-repository";
import { useWalletStore } from "@/lib/wallet-store";
import { useFlowStore } from "@/lib/flow-store";
import { connectSolana, detectSolanaWallet, signSolanaMessage, toBase64 } from "@/lib/solana-wallet";

export type WalletFamily = "evm" | "solana";

/** The account key the server reports: "0x…" for EVM, "sol:…" for Solana, "mail:…" for an email account (which picks its chain type on the start screen). */
export function familyOf(address: string | null): WalletFamily | null {
  return !address || address.startsWith("mail:") ? null : address.startsWith("sol:") ? "solana" : "evm";
}
export const isEmailAccount = (address: string | null) => !!address && address.startsWith("mail:");
export function displayAddress(address: string): string {
  if (address.startsWith("mail:")) return address.slice(5);
  const a = address.startsWith("sol:") ? address.slice(4) : address;
  return `${a.slice(0, 4 + (address.startsWith("sol:") ? 0 : 2))}…${a.slice(-4)}`;
}

interface AuthState {
  /** Whether the server has MongoDB and AUTH_SECRET set. When false, the app runs on browser storage only. */
  configured: boolean;
  address: string | null;
  busy: boolean;
  ready: boolean;
  error: string | null;
  /**
   * The wallet type picked at the start screen when accounts aren't enabled on the server (so no sign-in
   * happens). With accounts, the type comes from the signed-in address instead.
   */
  chosenFamily: WalletFamily | null;
  chooseFamily: (f: WalletFamily | null) => void;
  init: () => Promise<void>;
  signIn: (family: WalletFamily) => Promise<void>;
  signOut: () => Promise<void>;
  /** A server call said the session is gone: go back to the sign-in screen, keeping the canvas. */
  sessionEnded: () => void;
  /** Set when the signed-in account is an admin (listed in ADMIN_ACCOUNTS, or made one from /admin). */
  admin: boolean;
  /** Whether the server can send sign-in links by email. */
  emailSignIn: boolean;
  /** Asks for a sign-in link. Returns a dev-only link when the server shows it instead of sending it. */
  emailStart: (email: string) => Promise<{ ok: boolean; devLink?: string }>;
  /** Spends the token from a sign-in link. */
  emailVerify: (token: string) => Promise<boolean>;
}

async function postJson<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(json?.error ?? "Sign-in failed.");
  return json as T;
}

const FAMILY_KEY = "afb.family.v1";
let inited: Promise<void> | null = null;

/**
 * Wallets (EIP-1193) usually reject with a plain object { code, message }, not an Error, so read both shapes.
 * Exported for tests.
 */
export function signInErrorText(e: unknown): string {
  const o = (e && typeof e === "object" ? e : {}) as { code?: number | string; message?: unknown; shortMessage?: unknown; reason?: unknown; data?: { message?: unknown } };
  const raw = [e instanceof Error ? e.message : null, o.shortMessage, o.message, o.reason, o.data?.message, typeof e === "string" ? e : null].find((x) => typeof x === "string" && x.trim()) as string | undefined;
  const code = o.code;
  if (code === 4001 || code === "ACTION_REJECTED" || (raw && /reject|denied|cancel/i.test(raw))) return "Signature cancelled.";
  if (code === -32002) return "Your wallet already has a request waiting. Open the wallet extension, finish or reject it, then try again.";
  if (code === 4100) return "Your wallet hasn't approved this site yet. Open the wallet, unlock it and approve the connection, then try again.";
  if (code === 4900 || code === 4901) return "Your wallet isn't connected to a network. Open the wallet and check it's online, then try again.";
  if (raw) return `Sign-in failed: ${raw.slice(0, 200)}${code !== undefined ? ` (code ${code})` : ""}`;
  return code !== undefined ? `Sign-in failed (wallet error code ${code}). Open the wallet and check it is unlocked and has this site connected.` : "Sign-in failed. Open the wallet and check it is unlocked, then try again.";
}

export const useAuthStore = create<AuthState>((set, get) => {
  const remote = new RemoteFlowRepository(() => {
    // The server says the session ended (expired or cleared): fall back to this browser.
    setRepository(null);
    set({ address: null, error: "Your session ended. Sign in again to sync." });
  });
  const apply = (address: string | null) => {
    setRepository(address ? remote : null);
    set({ address });
  };

  return {
    configured: false,
    admin: false,
    emailSignIn: false,
    emailStart: async (email) => {
      set({ busy: true, error: null });
      try {
        const out = await postJson<{ devLink?: string }>("/api/auth/email/start", { email });
        return { ok: true, devLink: out.devLink };
      } catch (e) {
        set({ error: e instanceof Error ? e.message : "Couldn't send the link." });
        return { ok: false };
      } finally {
        set({ busy: false });
      }
    },
    emailVerify: async (token) => {
      set({ busy: true, error: null });
      try {
        const out = await postJson<{ address: string }>("/api/auth/email/verify", { token });
        apply(out.address);
        const s = (await (await fetch("/api/auth/session", { cache: "no-store" })).json().catch(() => ({}))) as { admin?: boolean };
        set({ admin: !!s.admin });
        return true;
      } catch (e) {
        set({ error: e instanceof Error ? e.message : "That sign-in link didn't work." });
        return false;
      } finally {
        set({ busy: false });
      }
    },
    address: null,
    busy: false,
    ready: false,
    error: null,
    chosenFamily: null,
    chooseFamily: (f) => {
      try {
        if (f) window.localStorage.setItem(FAMILY_KEY, f);
        else window.localStorage.removeItem(FAMILY_KEY);
      } catch {
        /* best effort */
      }
      set({ chosenFamily: f, error: null });
    },

    init: () => {
      if (!inited) {
        inited = (async () => {
          try {
            const res = await fetch("/api/auth/session", { cache: "no-store" });
            const j = (await res.json()) as { configured: boolean; address: string | null; admin?: boolean; suspended?: boolean; emailSignIn?: boolean };
            set({ configured: j.configured, admin: !!j.admin, emailSignIn: !!j.emailSignIn, ...(j.suspended ? { error: "This account has been suspended." } : {}) });
            apply(j.address);
            try {
              const f = window.localStorage.getItem(FAMILY_KEY);
              if (f === "evm" || f === "solana") set({ chosenFamily: f });
            } catch {
              /* ignore */
            }
          } catch {
            /* offline or no server: stay on browser storage */
          } finally {
            set({ ready: true });
          }
        })();
      }
      return inited;
    },

    signIn: async (family) => {
      if (get().busy) return;
      set({ busy: true, error: null });
      try {
        let address: string;
        let sign: (message: string) => Promise<string>;
        if (family === "solana") {
          const wallet = detectSolanaWallet();
          if (!wallet) throw new Error("No Solana wallet found. Install Phantom or Solflare, then try again.");
          address = await connectSolana(wallet);
          sign = async (m) => toBase64(await signSolanaMessage(wallet, m));
        } else {
          const provider = window.ethereum;
          if (!provider) throw new Error("No EVM wallet found. Install MetaMask or Core, then try again.");
          const w = useWalletStore.getState();
          if (!w.address) await w.connect();
          const a = useWalletStore.getState().address;
          if (!a) throw new Error(useWalletStore.getState().error ?? "Connect your wallet to sign in.");
          address = a;
          sign = async (m) => {
            // Hex is what the spec expects and what every wallet accepts; some (Phantom, Coinbase, Trust) refuse raw text.
            const hex = stringToHex(m);
            try {
              return (await provider.request({ method: "personal_sign", params: [hex, a] })) as string;
            } catch (e) {
              const code = (e as { code?: number })?.code;
              if (code === 4001 || code === -32002 || /reject|denied|cancel/i.test(String((e as Error)?.message))) throw e;
              // A few older wallets only take plain text; try that once before giving up.
              return (await provider.request({ method: "personal_sign", params: [m, a] })) as string;
            }
          };
        }

        const r = await fetch(`/api/auth/nonce?family=${family}&address=${encodeURIComponent(address)}`, { cache: "no-store" });
        const challenge = (await r.json()) as { nonce?: string; message?: string; error?: string };
        if (!r.ok || !challenge.nonce || !challenge.message) throw new Error(challenge.error ?? "Couldn't start sign-in.");

        const signature = await sign(challenge.message);
        const out = await postJson<{ address: string }>("/api/auth/verify", { nonce: challenge.nonce, signature });
        apply(out.address);
        void fetch("/api/auth/session", { cache: "no-store" })
          .then((r) => r.json())
          .then((j: { admin?: boolean }) => set({ admin: !!j.admin }))
          .catch(() => undefined);
      } catch (e) {
        set({ error: signInErrorText(e) });
      } finally {
        set({ busy: false });
      }
    },

    sessionEnded: () => {
      if (!get().configured || !get().address) return;
      setRepository(null);
      set({ address: null, admin: false, error: "Your session ended. Sign in again to keep going." });
    },

    signOut: async () => {
      try {
        await postJson("/api/auth/logout");
      } catch {
        /* the cookie expires on its own; still leave locally */
      }
      apply(null);
      set({ admin: false });
      get().chooseFamily(null);
      // Leave nothing of this account's work on screen for whoever uses the browser next.
      useFlowStore.setState({ nodes: [], edges: [], deployTarget: null, selectedNodeId: null, flowTitle: "Untitled flow" });
    },
  };
});

/** Which builder the user is in: from the signed-in account when accounts are on, else the start-screen choice. */
export function useWalletFamily(): WalletFamily | null {
  const configured = useAuthStore((s) => s.configured);
  const address = useAuthStore((s) => s.address);
  const chosen = useAuthStore((s) => s.chosenFamily);
  return configured ? familyOf(address) ?? (isEmailAccount(address) ? chosen : null) : chosen;
}
