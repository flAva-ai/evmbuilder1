<<<<<<< HEAD
<<<<<<< HEAD
import type { BillingUpdate, EventDoc, FlowDb, FlowDoc, NonceDoc, Plan, UsageDoc, UsageRow, UserDoc, MonitorDoc, AlertDoc, DeploymentDoc, TeamDoc, TeamMemberDoc, TeamInviteDoc, TeamItemDoc, TeamItemSummary, TeamEventDoc, SettingsDoc, CodeDoc, FeedbackDoc, AdDoc } from "./flow-db";
=======
import type { BillingUpdate, EventDoc, FlowDb, FlowDoc, NonceDoc, Plan, UsageDoc, UsageRow, UserDoc, MonitorDoc, AlertDoc, DeploymentDoc, TeamDoc, TeamMemberDoc, TeamInviteDoc, TeamItemDoc, TeamItemSummary, TeamEventDoc, SettingsDoc, CodeDoc, FeedbackDoc } from "./flow-db";
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
import type { BillingUpdate, EventDoc, FlowDb, FlowDoc, NonceDoc, Plan, UsageDoc, UsageRow, UserDoc, MonitorDoc, AlertDoc, DeploymentDoc, TeamDoc, TeamMemberDoc, TeamInviteDoc, TeamItemDoc, TeamItemSummary, TeamEventDoc, SettingsDoc, CodeDoc, FeedbackDoc } from "./flow-db";
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480

/** In-memory stand-in for MongoDB. Used by tests and by `AFB_DEV_MEMORY_DB=1` for local development only. */
export class MemoryFlowDb implements FlowDb {
  flows = new Map<string, FlowDoc>();
  nonces = new Map<string, NonceDoc>();
  users = new Map<string, UserDoc>();
  usage: UsageDoc[] = [];
  events: EventDoc[] = [];
  monitors = new Map<string, MonitorDoc>();
  deployments = new Map<string, DeploymentDoc>();
  alerts: AlertDoc[] = [];
  teams = new Map<string, TeamDoc>();
  teamMembers = new Map<string, TeamMemberDoc>();
  teamInvites = new Map<string, TeamInviteDoc>();
  teamItems = new Map<string, TeamItemDoc>();
  teamEvents: TeamEventDoc[] = [];
  settings: SettingsDoc | null = null;
  feedback: FeedbackDoc[] = [];
<<<<<<< HEAD
<<<<<<< HEAD
  ads = new Map<string, AdDoc>();
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
  codes = new Map<string, CodeDoc>();

  async listFlows(owner: string) {
    return [...this.flows.values()]
      .filter((f) => f.owner === owner)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((f) => ({ _id: f._id, title: f.title, nodeCount: f.nodeCount, updatedAt: f.updatedAt }));
  }
  async getFlow(owner: string, id: string) {
    const f = this.flows.get(id);
    return f && f.owner === owner ? structuredClone(f) : null;
  }
  async countFlows(owner: string) {
    return [...this.flows.values()].filter((f) => f.owner === owner).length;
  }
  async insertFlow(doc: FlowDoc) {
    this.flows.set(doc._id, structuredClone(doc));
  }
  async updateFlow(owner: string, id: string, patch: Partial<FlowDoc>) {
    const f = this.flows.get(id);
    if (!f || f.owner !== owner) return false;
    Object.assign(f, structuredClone(patch));
    return true;
  }
  async deleteFlow(owner: string, id: string) {
    const f = this.flows.get(id);
    if (!f || f.owner !== owner) return false;
    return this.flows.delete(id);
  }
  async insertNonce(doc: NonceDoc) {
    this.nonces.set(doc._id, doc);
  }
  async takeNonce(id: string) {
    const n = this.nonces.get(id) ?? null;
    this.nonces.delete(id);
    return n;
  }

  async upsertUser(owner: string, now: number, login: boolean) {
    let u = this.users.get(owner);
    if (!u) {
      const solana = owner.startsWith("sol:");
      const mail = owner.startsWith("mail:");
      u = { _id: owner, family: mail ? "email" : solana ? "solana" : "evm", address: mail || solana ? owner.slice(solana ? 4 : 5) : owner, plan: "free", planUntil: null, createdAt: now, lastLoginAt: now, loginCount: login ? 1 : 0 };
      this.users.set(owner, u);
    } else if (login) {
      u.lastLoginAt = now;
      u.loginCount++;
    }
    return structuredClone(u);
  }
  async setUserFlags(owner: string, flags: { admin?: boolean; suspended?: boolean }) {
    const u = this.users.get(owner);
    if (!u) return false;
    if (flags.admin !== undefined) u.admin = flags.admin;
    if (flags.suspended !== undefined) u.suspended = flags.suspended;
    return true;
  }
  async getSettings() {
    return this.settings ? structuredClone(this.settings) : null;
  }
  async putSettings(doc: SettingsDoc) {
    this.settings = structuredClone(doc);
  }
  async insertCode(doc: CodeDoc) {
    if (this.codes.has(doc._id)) return false;
    this.codes.set(doc._id, structuredClone(doc));
    return true;
  }
  async getCode(code: string) {
    const c = this.codes.get(code);
    return c ? structuredClone(c) : null;
  }
  async listCodes(limit: number) {
    return [...this.codes.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map((c) => structuredClone(c));
  }
  async setCodeDisabled(code: string, disabled: boolean) {
    const c = this.codes.get(code);
    if (!c) return false;
    c.disabled = disabled;
    return true;
  }
  async redeemCode(code: string, owner: string, now: number) {
    const c = this.codes.get(code);
    if (!c) return { ok: false as const, reason: "unknown" as const };
    if (c.disabled) return { ok: false as const, reason: "disabled" as const };
    if (c.expiresAt !== null && c.expiresAt <= now) return { ok: false as const, reason: "expired" as const };
    if (c.redeemedBy.includes(owner)) return { ok: false as const, reason: "already_used" as const };
    if (c.uses >= c.maxUses) return { ok: false as const, reason: "used_up" as const };
    c.uses++;
    c.redeemedBy.push(owner);
    return { ok: true as const, code: structuredClone(c) };
  }
  async releaseCode(code: string, owner: string) {
    const c = this.codes.get(code);
    if (!c || !c.redeemedBy.includes(owner)) return;
    c.uses = Math.max(0, c.uses - 1);
    c.redeemedBy = c.redeemedBy.filter((o) => o !== owner);
  }
<<<<<<< HEAD
<<<<<<< HEAD
  async insertAd(doc: AdDoc) {
    this.ads.set(doc._id, structuredClone(doc));
  }
  async getAd(id: string) {
    const a = this.ads.get(id);
    return a ? structuredClone(a) : null;
  }
  async listAds(limit: number) {
    return [...this.ads.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map((a) => structuredClone(a));
  }
  async updateAd(id: string, fields: Partial<AdDoc>) {
    const a = this.ads.get(id);
    if (!a) return false;
    Object.assign(a, structuredClone(fields));
    return true;
  }
  async deleteAd(id: string) {
    return this.ads.delete(id);
  }
  async bumpAd(id: string, field: "impressions" | "clicks") {
    const a = this.ads.get(id);
    if (a) a[field]++;
  }
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
  async insertFeedback(doc: FeedbackDoc) {
    this.feedback.push(structuredClone(doc));
  }
  async listFeedback(limit: number) {
    return [...this.feedback].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map((f) => structuredClone(f));
  }
  async setFeedbackStatus(id: string, status: "new" | "done") {
    const f = this.feedback.find((x) => x._id === id);
    if (!f) return false;
    f.status = status;
    return true;
  }
  async deleteFeedback(id: string) {
    const n = this.feedback.length;
    this.feedback = this.feedback.filter((x) => x._id !== id);
    return this.feedback.length < n;
  }
  async listTeams(limit: number) {
    return [...this.teams.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map((t) => structuredClone(t));
  }
  async getUser(owner: string) {
    const u = this.users.get(owner);
    return u ? structuredClone(u) : null;
  }
  async setPlan(owner: string, plan: Plan, planUntil: number | null) {
    const u = this.users.get(owner);
    if (!u) return false;
    u.plan = plan;
    u.planUntil = plan === "free" ? null : planUntil;
    return true;
  }
  async applyBilling(owner: string, b: BillingUpdate) {
    const u = this.users.get(owner);
    if (!u || (u.billingEventAt !== undefined && u.billingEventAt > b.eventAt)) return false;
    u.plan = b.plan;
    u.planUntil = b.plan === "free" ? null : b.planUntil;
    if (b.customerId) u.stripeCustomerId = b.customerId;
    if (b.subscriptionId) u.stripeSubscriptionId = b.subscriptionId;
    if (b.cancelAtPeriodEnd !== undefined) u.cancelAtPeriodEnd = b.cancelAtPeriodEnd;
    u.billingEventAt = b.eventAt;
    return true;
  }
  async findUserByCustomer(customerId: string) {
    for (const u of this.users.values()) if (u.stripeCustomerId === customerId) return structuredClone(u);
    return null;
  }
  async listUsers(limit: number) {
    return [...this.users.values()].sort((a, b) => b.lastLoginAt - a.lastLoginAt).slice(0, limit).map((u) => structuredClone(u));
  }
  async insertUsage(doc: UsageDoc) {
    this.usage.push(structuredClone(doc));
    if (this.usage.length > 200_000) this.usage.splice(0, 50_000);
  }
  private ok(e: UsageDoc) {
    return e.status >= 200 && e.status < 300;
  }
  async countUsage(owner: string, feature: string, since: number) {
    return this.usage.filter((e) => e.owner === owner && e.feature === feature && e.at >= since && this.ok(e)).length;
  }
  async usageByFeature(owner: string, since: number) {
    const out: Record<string, number> = {};
    for (const e of this.usage) if (e.owner === owner && e.at >= since && this.ok(e)) out[e.feature] = (out[e.feature] ?? 0) + 1;
    return out;
  }
  async usageReport(since: number) {
    const rows = new Map<string, UsageRow>();
    for (const e of this.usage) {
      if (e.at < since) continue;
      const k = `${e.owner}|${e.feature}`;
      const r = rows.get(k) ?? { owner: e.owner, feature: e.feature, ok: 0, errors: 0, lastAt: 0, usd: 0 };
      if (this.ok(e)) r.ok++;
      else r.errors++;
      r.lastAt = Math.max(r.lastAt, e.at);
      r.usd += typeof e.meta?.usd === "number" ? e.meta.usd : 0;
      rows.set(k, r);
    }
    return [...rows.values()];
  }
  async usageEvents(opts: { since?: number; owner?: string; limit: number }) {
    const out: UsageDoc[] = [];
    for (let i = this.usage.length - 1; i >= 0 && out.length < opts.limit; i--) {
      const e = this.usage[i];
      if (opts.since && e.at < opts.since) continue;
      if (opts.owner && e.owner !== opts.owner) continue;
      out.push(structuredClone(e));
    }
    return out;
  }

  async insertEvent(doc: EventDoc) {
    this.events.push(structuredClone(doc));
    if (this.events.length > 200_000) this.events.splice(0, 50_000);
  }

  async eventsSince(since: number, limit: number) {
    const out: EventDoc[] = [];
    for (let i = this.events.length - 1; i >= 0 && out.length < limit; i--) if (this.events[i].at >= since) out.push(this.events[i]);
    return out;
  }

  async listDeployments(owner: string) {
    return [...this.deployments.values()].filter((d) => d.owner === owner).sort((a, b) => b.createdAt - a.createdAt).map((d) => structuredClone(d));
  }
  async countDeployments(owner: string) {
    return [...this.deployments.values()].filter((d) => d.owner === owner).length;
  }
  async insertDeployment(doc: DeploymentDoc) {
    const same = [...this.deployments.values()].find((d) => d.owner === doc.owner && d.family === doc.family && d.network === doc.network && d.chainId === doc.chainId && d.address.toLowerCase() === doc.address.toLowerCase());
    if (same) return structuredClone(same);
    this.deployments.set(doc._id, structuredClone(doc));
    return structuredClone(doc);
  }
  async updateDeployment(owner: string, id: string, patch: Partial<DeploymentDoc>) {
    const d = this.deployments.get(id);
    if (!d || d.owner !== owner) return false;
    Object.assign(d, patch);
    return true;
  }
  async deleteDeployment(owner: string, id: string) {
    const d = this.deployments.get(id);
    if (!d || d.owner !== owner) return false;
    this.deployments.delete(id);
    return true;
  }
  async listMonitors(owner: string) {
    return [...this.monitors.values()].filter((m) => m.owner === owner).sort((a, b) => b.createdAt - a.createdAt).map((m) => structuredClone(m));
  }
  async getMonitor(owner: string, id: string) {
    const m = this.monitors.get(id);
    return m && m.owner === owner ? structuredClone(m) : null;
  }
  async countMonitors(owner: string) {
    return [...this.monitors.values()].filter((m) => m.owner === owner).length;
  }
  async insertMonitor(doc: MonitorDoc) {
    this.monitors.set(doc._id, structuredClone(doc));
  }
  async updateMonitor(owner: string, id: string, patch: Partial<MonitorDoc>) {
    const m = this.monitors.get(id);
    if (!m || m.owner !== owner) return false;
    Object.assign(m, structuredClone(patch));
    return true;
  }
  async deleteMonitor(owner: string, id: string) {
    const m = this.monitors.get(id);
    if (!m || m.owner !== owner) return false;
    this.monitors.delete(id);
    return true;
  }
  async dueMonitors(limit: number) {
    return [...this.monitors.values()].filter((m) => m.enabled).sort((a, b) => (a.state.lastRunAt ?? 0) - (b.state.lastRunAt ?? 0)).slice(0, limit).map((m) => structuredClone(m));
  }
  async insertAlert(doc: AlertDoc) {
    this.alerts.push(structuredClone(doc));
    if (this.alerts.length > 50_000) this.alerts.splice(0, 10_000);
  }
  async listAlerts(owner: string, limit: number) {
    const out: AlertDoc[] = [];
    for (let i = this.alerts.length - 1; i >= 0 && out.length < limit; i--) if (this.alerts[i].owner === owner) out.push(structuredClone(this.alerts[i]));
    return out;
  }

  async insertTeam(team: TeamDoc, admin: TeamMemberDoc) {
    this.teams.set(team._id, structuredClone(team));
    this.teamMembers.set(admin._id, structuredClone(admin));
  }
  async getTeam(id: string) {
    const t = this.teams.get(id);
    return t ? structuredClone(t) : null;
  }
  async deleteTeam(id: string) {
    this.teams.delete(id);
    for (const [k, m] of this.teamMembers) if (m.teamId === id) this.teamMembers.delete(k);
    for (const [k, v] of this.teamInvites) if (v.teamId === id) this.teamInvites.delete(k);
    for (const [k, v] of this.teamItems) if (v.teamId === id) this.teamItems.delete(k);
    this.teamEvents = this.teamEvents.filter((e) => e.teamId !== id);
  }
  async addTeamEvent(doc: TeamEventDoc) {
    this.teamEvents.push(structuredClone(doc));
    const mine = this.teamEvents.filter((e) => e.teamId === doc.teamId);
    if (mine.length > 200) {
      const drop = new Set(mine.sort((a, b) => a.at - b.at).slice(0, mine.length - 200));
      this.teamEvents = this.teamEvents.filter((e) => !drop.has(e));
    }
  }
  async listTeamEvents(teamId: string, limit: number) {
    return this.teamEvents.filter((e) => e.teamId === teamId).sort((a, b) => b.at - a.at).slice(0, limit).map((e) => structuredClone(e));
  }
  async listMemberships(member: string) {
    const out: { team: TeamDoc; role: TeamMemberDoc["role"] }[] = [];
    for (const m of this.teamMembers.values()) {
      const t = m.member === member ? this.teams.get(m.teamId) : undefined;
      if (t) out.push({ team: structuredClone(t), role: m.role });
    }
    return out.sort((a, b) => b.team.createdAt - a.team.createdAt);
  }
  async countTeamsCreatedBy(member: string) {
    return [...this.teams.values()].filter((t) => t.createdBy === member).length;
  }
  async listMembers(teamId: string) {
    return [...this.teamMembers.values()].filter((m) => m.teamId === teamId).sort((a, b) => a.addedAt - b.addedAt).map((m) => structuredClone(m));
  }
  async getMembership(teamId: string, member: string) {
    const m = this.teamMembers.get(`${teamId}|${member}`);
    return m ? structuredClone(m) : null;
  }
  async putMember(doc: TeamMemberDoc) {
    this.teamMembers.set(doc._id, structuredClone(doc));
  }
  async removeMember(teamId: string, member: string) {
    return this.teamMembers.delete(`${teamId}|${member}`);
  }
  async insertInvite(doc: TeamInviteDoc) {
    this.teamInvites.set(doc._id, structuredClone(doc));
  }
  async takeInvite(code: string, now: number) {
    const v = this.teamInvites.get(code);
    if (!v) return null;
    this.teamInvites.delete(code);
    return v.expiresAt > now ? structuredClone(v) : null;
  }
  async listInvites(teamId: string, now: number) {
    return [...this.teamInvites.values()].filter((v) => v.teamId === teamId && v.expiresAt > now).sort((a, b) => b.createdAt - a.createdAt).map((v) => structuredClone(v));
  }
  async deleteInvite(teamId: string, code: string) {
    const v = this.teamInvites.get(code);
    return !!v && v.teamId === teamId && this.teamInvites.delete(code);
  }
  async insertItem(doc: TeamItemDoc) {
    this.teamItems.set(doc._id, structuredClone(doc));
  }
  async listItems(teamId: string) {
    return [...this.teamItems.values()].filter((i) => i.teamId === teamId).sort((a, b) => b.createdAt - a.createdAt).map(({ payload: _p, ...rest }): TeamItemSummary => { void _p; return structuredClone(rest); });
  }
  async getItem(teamId: string, id: string) {
    const i = this.teamItems.get(id);
    return i && i.teamId === teamId ? structuredClone(i) : null;
  }
  async countItems(teamId: string) {
    return [...this.teamItems.values()].filter((i) => i.teamId === teamId).length;
  }
  async deleteItem(teamId: string, id: string) {
    const i = this.teamItems.get(id);
    return !!i && i.teamId === teamId && this.teamItems.delete(id);
  }
}
