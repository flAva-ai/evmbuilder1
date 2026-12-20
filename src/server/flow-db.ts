import type { FlowEdge, FlowNode } from "@/types/flow";

/** One stored flow. `owner` is the lowercase wallet address that created it. */
export interface FlowDoc {
  _id: string;
  owner: string;
  title: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  deployTarget: string | null;
  nodeCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface FlowSummaryDoc {
  _id: string;
  title: string;
  nodeCount: number;
  updatedAt: number;
}

export interface NonceDoc {
  _id: string;
  address: string;
  message: string;
  createdAt: number;
}

export type Plan = "free" | "pro";

/** One account, created on first sign-in. `_id` is the owner key ("0x…" or "sol:…"). */
export interface UserDoc {
  _id: string;
  family: "evm" | "solana";
  address: string;
  plan: Plan;
  /** When a paid plan ends (ms since epoch). null means no end date. Ignored for the free plan. */
  planUntil: number | null;
  createdAt: number;
  lastLoginAt: number;
  loginCount: number;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  /** True when the subscription is set to end at the close of the paid period. */
  cancelAtPeriodEnd?: boolean;
  /** Stripe event time (ms) of the newest billing update applied, so a late-arriving older event can't undo a newer one. */
  billingEventAt?: number;
}

export interface BillingUpdate {
  plan: Plan;
  planUntil: number | null;
  customerId?: string;
  subscriptionId?: string;
  cancelAtPeriodEnd?: boolean;
  eventAt: number;
}

/** One metered call. `status` is the HTTP status the caller got; only 2xx counts toward a quota. */
export interface UsageDoc {
  _id: string;
  owner: string;
  feature: string;
  at: number;
  status: number;
  ms: number;
  meta?: Record<string, string | number>;
}

export interface UsageRow {
  owner: string;
  feature: string;
  ok: number;
  errors: number;
  lastAt: number;
  /** Estimated AI spend in dollars (sum of meta.usd). */
  usd: number;
}

/**
 * One analytics event. Page views and deployments only; no IP address, user agent or cookie is stored.
 * `visitor` is a random id the browser makes for itself, so repeat visits can be counted without knowing who someone is.
 */
export interface EventDoc {
  _id: string;
  kind: "pageview" | "deploy";
  at: number;
  visitor: string;
  /** Page views: the path visited, e.g. "/" or "/pricing". */
  path: string | null;
  /** Page views: the site the visitor came from (host only), if any. */
  referrer: string | null;
  family: "evm" | "solana" | null;
  /** The signed-in account, set by the server from the session (never by the browser). */
  owner: string | null;
  /** Deploys: the network, e.g. "fuji", "ethereum" or "devnet". */
  network: string | null;
  /** Deploys: whether it was confirmed. */
  ok: boolean | null;
  /** Deploys: transaction hash, contract address or program id. */
  ref: string | null;
  /** Deploys: contract or program name. */
  label: string | null;
}

/**
 * The only database surface the app uses. Every flow query takes the owner, so a user can never reach
 * another user's flow by guessing an id. MongoFlowDb is the real implementation; tests use an in-memory one.
 */
export interface FlowDb {
  listFlows(owner: string): Promise<FlowSummaryDoc[]>;
  getFlow(owner: string, id: string): Promise<FlowDoc | null>;
  countFlows(owner: string): Promise<number>;
  insertFlow(doc: FlowDoc): Promise<void>;
  /** Returns false when no flow with that id belongs to the owner. */
  updateFlow(owner: string, id: string, patch: Partial<Omit<FlowDoc, "_id" | "owner" | "createdAt">>): Promise<boolean>;
  deleteFlow(owner: string, id: string): Promise<boolean>;
  insertNonce(doc: NonceDoc): Promise<void>;
  /** Atomically fetches and removes a nonce so it can only be used once. */
  takeNonce(id: string): Promise<NonceDoc | null>;

  /** Creates the user on first sight. With `login`, also stamps lastLoginAt and bumps loginCount. */
  upsertUser(owner: string, now: number, login: boolean): Promise<UserDoc>;
  getUser(owner: string): Promise<UserDoc | null>;
  setPlan(owner: string, plan: Plan, planUntil: number | null): Promise<boolean>;
  /** Applies a payment-provider update unless a newer one was already applied. False means it was stale or the user doesn't exist. */
  applyBilling(owner: string, u: BillingUpdate): Promise<boolean>;
  findUserByCustomer(customerId: string): Promise<UserDoc | null>;
  listUsers(limit: number): Promise<UserDoc[]>;
  insertUsage(doc: UsageDoc): Promise<void>;
  /** Successful (2xx) calls by this owner for one feature since a time. */
  countUsage(owner: string, feature: string, since: number): Promise<number>;
  /** Successful (2xx) calls per feature for one owner since a time. */
  usageByFeature(owner: string, since: number): Promise<Record<string, number>>;
  /** Per owner and feature totals across everyone since a time. */
  usageReport(since: number): Promise<UsageRow[]>;
  /** Newest first. */
  usageEvents(opts: { since?: number; owner?: string; limit: number }): Promise<UsageDoc[]>;
  insertEvent(doc: EventDoc): Promise<void>;
  /** Newest first. */
  eventsSince(since: number, limit: number): Promise<EventDoc[]>;
}
