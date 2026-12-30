import type { Plan, UserDoc } from "./flow-db";

/** Everything the server counts per user. `null` limit = logged but never blocked. */
export const FEATURES = {
  compile: "Solidity compiles",
  audit: "AI contract audits",
  assistant: "AI assistant messages",
  verify: "Import verifications",
  explorer_verify: "Explorer contract verifications",
  deploy_preview: "Deploy script previews",
  solana_overview: "Solana wallet lookups",
  solana_cost: "Solana deploy quotes",
  solana_inspect: "Solana account lookups",
  solana_decode: "Solana transaction lookups",
  solana_tx: "Solana transactions sent",
  monitor_check: "Monitor checks run by hand",
  vercel_deploy: "Vercel deployments",
  anchor_build: "Cloud program builds",
} as const;
export type Feature = keyof typeof FEATURES;
export const isFeature = (f: string): f is Feature => f in FEATURES;

/** Monthly limits per plan (the month is UTC). Change the numbers here when you set your prices. */
export const PLAN_LIMITS: Record<Plan, Record<Feature, number | null>> = {
  free: { compile: 100, audit: 3, assistant: 15, verify: 30, explorer_verify: 30, deploy_preview: 200, solana_overview: 600, solana_cost: 300, solana_inspect: 300, solana_decode: 200, solana_tx: null, monitor_check: 100, vercel_deploy: 10, anchor_build: 3 },
  pro: { compile: 5000, audit: 40, assistant: 300, verify: 1000, explorer_verify: 1000, deploy_preview: 5000, solana_overview: 30000, solana_cost: 10000, solana_inspect: 10000, solana_decode: 5000, solana_tx: null, monitor_check: 3000, vercel_deploy: 300, anchor_build: 100 },
};

/** How many monitors an account can keep. */
export const MONITOR_LIMITS: Record<Plan, number> = { free: 3, pro: 50 };

/** How many deployments an account can keep on its dashboard. */
export const DEPLOYMENT_LIMITS: Record<Plan, number> = { free: 25, pro: 500 };

/** A paid plan that has passed its end date counts as free. */
export function effectivePlan(user: Pick<UserDoc, "plan" | "planUntil"> | null, now = Date.now()): Plan {
  if (!user || user.plan !== "pro") return "free";
  return user.planUntil && user.planUntil < now ? "free" : "pro";
}

export function monthStart(now = Date.now()): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}
export function nextMonthStart(now = Date.now()): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
}

/** Accounts always allowed to open /admin: ADMIN_ACCOUNTS is a comma-separated list of wallet addresses (EVM or Solana) or email addresses. More admins can be added from /admin. */
export function adminKeys(): Set<string> {
  const out = new Set<string>();
  for (const raw of (process.env.ADMIN_ACCOUNTS ?? "").split(",")) {
    const a = raw.trim();
    if (!a) continue;
    if (/^0x[0-9a-fA-F]{40}$/.test(a)) out.add(a.toLowerCase());
    else if (/^sol:[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) out.add(a);
    else if (/^mail:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(a)) out.add(a.toLowerCase());
    else if (/^[^\s@:]+@[^\s@]+\.[^\s@]+$/.test(a)) out.add(`mail:${a.toLowerCase()}`);
    else if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) out.add(`sol:${a}`);
  }
  return out;
}
export const isAdmin = (owner: string | null) => !!owner && adminKeys().has(owner);

/** What the AI features cost us, in US dollars per million tokens. Used only to estimate cost per account. */
export const AI_PRICES: Record<string, { input: number; output: number }> = {
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-4-6": { input: 3, output: 15 },
};

export interface TokenUse {
  input: number;
  output: number;
  cacheRead?: number;
  cacheWrite?: number;
}

/** Estimated dollars for one call. Cache reads cost 0.1x the input price and 5-minute cache writes 1.25x. An unknown model is priced like Sonnet 4.6 so cost is never under-reported. */
export function aiCostUsd(model: string, t: TokenUse): number {
  const p = AI_PRICES[model] ?? AI_PRICES["claude-sonnet-4-6"];
  const usd = (t.input * p.input + (t.cacheRead ?? 0) * p.input * 0.1 + (t.cacheWrite ?? 0) * p.input * 1.25 + t.output * p.output) / 1_000_000;
  return Math.round(usd * 1e6) / 1e6;
}

/** Caps on what one AI request may contain, so a single call can't cost much more than the figures in the pricing table. */
export const AI_INPUT_LIMITS = { auditChars: 60_000, assistantMessages: 40, assistantMessageChars: 8_000, assistantGraphChars: 120_000 };

/** Team workspaces: creating one is a Pro feature; joining one is free. */
export const TEAM_LIMITS = { createdPerPerson: 3, members: 10, items: 100, inviteDays: 7 };
