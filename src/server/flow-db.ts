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
  /** "email" accounts sign in with a link and have no wallet attached. */
  family: "evm" | "solana" | "email";
  /** Wallet address, or the email address for an email account. */
  address: string;
  /** Set by an admin from /admin (accounts in ADMIN_ACCOUNTS are always admins). */
  admin?: boolean;
  /** Set by an admin: the account can't sign in or use the server. */
  suspended?: boolean;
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

/** One contract or program the person deployed with Flava (or added by hand), shown on their dashboard. */
export interface DeploymentDoc {
  _id: string;
  owner: string;
  family: "evm" | "solana";
  /** EVM: a chain key from the chain list, or "custom" with rpcUrl and chainId. Solana: devnet | testnet | mainnet. */
  network: string;
  networkLabel: string;
  rpcUrl?: string;
  chainId?: number;
  /** Contract address or program id. */
  address: string;
  name: string;
  label?: string;
  txHash?: string;
  /** EVM only: lets the dashboard read the contract. */
  abi?: unknown[];
  createdAt: number;
}

/** What the admin can change without a redeploy. One document, `_id: "settings"`. Every field is optional; missing means "built-in default". */
export interface SettingsDoc {
  _id: "settings";
  /** Monthly limits per plan and feature. A number sets the limit; null makes it unlimited. */
  planLimits?: { free?: Record<string, number | null>; pro?: Record<string, number | null> };
  monitorLimits?: { free?: number; pro?: number };
  deploymentLimits?: { free?: number; pro?: number };
  /** Per chain key. */
  chains?: Record<string, { enabled?: boolean; rpcUrl?: string; explorer?: string }>;
  site?: {
    /** false pauses new account creation (existing accounts can still sign in). */
    signupsOpen?: boolean;
    /** true makes the server refuse work from everyone except admins. */
    maintenance?: boolean;
    /** Shown at the top of every page when not empty. */
    banner?: string;
    bannerLevel?: "info" | "warning";
  };
<<<<<<< HEAD
<<<<<<< HEAD
  /** Ads shown to people without Pro. Everything is off until an admin switches it on. */
  ads?: AdSettings;
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
  updatedAt: number;
  updatedBy: string;
}

<<<<<<< HEAD
<<<<<<< HEAD
export const AD_PLACEMENTS = ["after-action", "dashboard", "guide", "pricing", "interstitial"] as const;
export type AdPlacement = (typeof AD_PLACEMENTS)[number];
export type AdOrder = "house-first" | "google-first" | "house-only" | "google-only";

export interface AdSettings {
  /** Master switch. false = nobody sees any ad. */
  enabled?: boolean;
  google?: {
    enabled?: boolean;
    /** ca-pub-1234567890123456 */
    publisherId?: string;
    /** The admin confirms Google's consent message is set up in AdSense (required for UK/EU visitors). */
    consentConfirmed?: boolean;
    /** AdSense ad-unit id per placement. Never used for "interstitial": Google doesn't allow its ads inside our own pop-ups. */
    slots?: Partial<Record<AdPlacement, string>>;
  };
  placements?: Partial<Record<AdPlacement, { enabled?: boolean; order?: AdOrder }>>;
  interstitial?: { minMinutesBetween?: number; maxPerSession?: number };
}

/** A sponsor or promo card made by the admin. */
export interface AdDoc {
  _id: string;
  name: string;
  title: string;
  body: string;
  cta: string;
  linkUrl: string;
  imageUrl: string | null;
  placements: AdPlacement[];
  /** Higher = shown more often among ads for the same slot. */
  weight: number;
  enabled: boolean;
  startsAt: number | null;
  endsAt: number | null;
  impressions: number;
  clicks: number;
  createdAt: number;
}

=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
/** A message sent from the feedback form. */
export interface FeedbackDoc {
  _id: string;
  kind: "bug" | "idea" | "question" | "praise";
  message: string;
  /** Where to reply, if the sender gave one. */
  contact: string | null;
  /** The signed-in account, if any. */
  owner: string | null;
  /** Path only (no query string), e.g. "/" or "/pricing". */
  page: string;
  family: "evm" | "solana" | null;
  userAgent: string;
  status: "new" | "done";
  createdAt: number;
}

/** A code that gives Pro for a number of days. `_id` is the code itself. */
export interface CodeDoc {
  _id: string;
  days: number;
  maxUses: number;
  uses: number;
  redeemedBy: string[];
  /** The code stops working at this time (ms). null = never. */
  expiresAt: number | null;
  disabled: boolean;
  note: string;
  createdBy: string;
  createdAt: number;
}

export type TeamRole = "admin" | "editor" | "viewer";

export interface TeamDoc {
  _id: string;
  name: string;
  /** Owner key of the person who created it. */
  createdBy: string;
  createdAt: number;
}

/** One person in one team. `_id` is `${teamId}|${member}`. */
export interface TeamMemberDoc {
  _id: string;
  teamId: string;
  /** Owner key ("0x…" or "sol:…"). */
  member: string;
  role: TeamRole;
  addedAt: number;
}

/** A single-use invitation. `_id` is the secret code. */
export interface TeamInviteDoc {
  _id: string;
  teamId: string;
  role: TeamRole;
  createdBy: string;
  createdAt: number;
  expiresAt: number;
}

/** Something shared with a team: a copy of a flow, or a deployment record. `payload` is the flow snapshot or the deployment fields. */
export interface TeamItemDoc {
  _id: string;
  teamId: string;
  kind: "flow" | "deployment";
  sharedBy: string;
  title: string;
  payload: unknown;
  createdAt: number;
}
/** One line in a team's activity log. `text` is plain and never holds secrets (no invitation codes). */
export interface TeamEventDoc {
  _id: string;
  teamId: string;
  at: number;
  actor: string;
  text: string;
}
export type TeamItemSummary = Omit<TeamItemDoc, "payload">;

export type MonitorKind = "events" | "control" | "balance" | "program" | "activity";

/** One thing a user wants watched. Checked by the cron route and by "Check now". */
export interface MonitorDoc {
  _id: string;
  owner: string;
  name: string;
  family: "evm" | "solana";
  /** EVM: a chain key from the chain list, or "custom" with rpcUrl and chainId. Solana: devnet | testnet | mainnet. */
  network: string;
  rpcUrl?: string;
  chainId?: number;
  /** Contract address, program id or wallet. */
  target: string;
  kind: MonitorKind;
  /** events: only these event names (needs abi). balance: threshold in native units (ETH/SOL) and direction. activity: failedOnly. */
  params: { events?: string[]; abi?: string; threshold?: string; direction?: "below" | "above"; failedOnly?: boolean };
  webhook: string;
  enabled: boolean;
  createdAt: number;
  /** What was seen last, so only changes raise an alert. */
  state: { cursor?: string; value?: string; lastRunAt?: number; lastError?: string | null; runs?: number };
}

export interface AlertDoc {
  _id: string;
  owner: string;
  monitorId: string;
  monitorName: string;
  at: number;
  message: string;
  link?: string;
  /** Whether the webhook accepted it. */
  delivered: boolean;
  deliveryError?: string;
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
  /** Changes admin / suspended on an account. Returns false when it doesn't exist. */
  setUserFlags(owner: string, flags: { admin?: boolean; suspended?: boolean }): Promise<boolean>;
  getSettings(): Promise<SettingsDoc | null>;
  putSettings(doc: SettingsDoc): Promise<void>;
  insertCode(doc: CodeDoc): Promise<boolean>;
  getCode(code: string): Promise<CodeDoc | null>;
  listCodes(limit: number): Promise<CodeDoc[]>;
  /** Turns a code off (or back on). */
  setCodeDisabled(code: string, disabled: boolean): Promise<boolean>;
  /**
   * Uses a code once for this account, atomically: it must exist, be on, not expired, have uses left, and not
   * already have been used by this account. Returns the code, or the reason it was refused.
   */
  redeemCode(code: string, owner: string, now: number): Promise<{ ok: true; code: CodeDoc } | { ok: false; reason: "unknown" | "disabled" | "expired" | "used_up" | "already_used" }>;
  /** Puts a use back (for when granting the plan failed after the code was spent). */
  releaseCode(code: string, owner: string): Promise<void>;
<<<<<<< HEAD
<<<<<<< HEAD
  insertAd(doc: AdDoc): Promise<void>;
  getAd(id: string): Promise<AdDoc | null>;
  listAds(limit: number): Promise<AdDoc[]>;
  /** Replaces the editable fields (not the counters). */
  updateAd(id: string, fields: Partial<Omit<AdDoc, "_id" | "impressions" | "clicks" | "createdAt">>): Promise<boolean>;
  deleteAd(id: string): Promise<boolean>;
  bumpAd(id: string, field: "impressions" | "clicks"): Promise<void>;
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
  insertFeedback(doc: FeedbackDoc): Promise<void>;
  /** Newest first. */
  listFeedback(limit: number): Promise<FeedbackDoc[]>;
  setFeedbackStatus(id: string, status: "new" | "done"): Promise<boolean>;
  deleteFeedback(id: string): Promise<boolean>;
  /** Newest first, for the admin screen. */
  listTeams(limit: number): Promise<TeamDoc[]>;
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

  listDeployments(owner: string): Promise<DeploymentDoc[]>;
  countDeployments(owner: string): Promise<number>;
  /** Adds the deployment, or returns the one already stored for the same network and address. */
  insertDeployment(doc: DeploymentDoc): Promise<DeploymentDoc>;
  updateDeployment(owner: string, id: string, patch: Partial<Pick<DeploymentDoc, "label">>): Promise<boolean>;
  deleteDeployment(owner: string, id: string): Promise<boolean>;
  insertTeam(team: TeamDoc, admin: TeamMemberDoc): Promise<void>;
  getTeam(id: string): Promise<TeamDoc | null>;
  /** Removes the team with its members, invitations and shared items. */
  deleteTeam(id: string): Promise<void>;
  /** Every team this person belongs to, with their role. */
  listMemberships(member: string): Promise<{ team: TeamDoc; role: TeamRole }[]>;
  countTeamsCreatedBy(member: string): Promise<number>;
  listMembers(teamId: string): Promise<TeamMemberDoc[]>;
  getMembership(teamId: string, member: string): Promise<TeamMemberDoc | null>;
  putMember(doc: TeamMemberDoc): Promise<void>;
  removeMember(teamId: string, member: string): Promise<boolean>;
  insertInvite(doc: TeamInviteDoc): Promise<void>;
  /** Atomically fetches and removes an invitation so it works once. Returns null when it is unknown or expired. */
  takeInvite(code: string, now: number): Promise<TeamInviteDoc | null>;
  listInvites(teamId: string, now: number): Promise<TeamInviteDoc[]>;
  deleteInvite(teamId: string, code: string): Promise<boolean>;
  addTeamEvent(doc: TeamEventDoc): Promise<void>;
  /** Newest first. Only the latest 200 per team are kept. */
  listTeamEvents(teamId: string, limit: number): Promise<TeamEventDoc[]>;
  insertItem(doc: TeamItemDoc): Promise<void>;
  /** Newest first, without the payload. */
  listItems(teamId: string): Promise<TeamItemSummary[]>;
  getItem(teamId: string, id: string): Promise<TeamItemDoc | null>;
  countItems(teamId: string): Promise<number>;
  deleteItem(teamId: string, id: string): Promise<boolean>;
  listMonitors(owner: string): Promise<MonitorDoc[]>;
  getMonitor(owner: string, id: string): Promise<MonitorDoc | null>;
  countMonitors(owner: string): Promise<number>;
  insertMonitor(doc: MonitorDoc): Promise<void>;
  updateMonitor(owner: string, id: string, patch: Partial<Pick<MonitorDoc, "enabled" | "name" | "webhook" | "state">>): Promise<boolean>;
  deleteMonitor(owner: string, id: string): Promise<boolean>;
  /** Every enabled monitor of every user, oldest-checked first (for the scheduled run). */
  dueMonitors(limit: number): Promise<MonitorDoc[]>;
  insertAlert(doc: AlertDoc): Promise<void>;
  /** Newest first. */
  listAlerts(owner: string, limit: number): Promise<AlertDoc[]>;
}
