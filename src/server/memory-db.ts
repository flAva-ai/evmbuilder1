import type { BillingUpdate, EventDoc, FlowDb, FlowDoc, NonceDoc, Plan, UsageDoc, UsageRow, UserDoc, MonitorDoc, AlertDoc } from "./flow-db";

/** In-memory stand-in for MongoDB. Used by tests and by `AFB_DEV_MEMORY_DB=1` for local development only. */
export class MemoryFlowDb implements FlowDb {
  flows = new Map<string, FlowDoc>();
  nonces = new Map<string, NonceDoc>();
  users = new Map<string, UserDoc>();
  usage: UsageDoc[] = [];
  events: EventDoc[] = [];
  monitors = new Map<string, MonitorDoc>();
  alerts: AlertDoc[] = [];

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
      u = { _id: owner, family: solana ? "solana" : "evm", address: solana ? owner.slice(4) : owner, plan: "free", planUntil: null, createdAt: now, lastLoginAt: now, loginCount: login ? 1 : 0 };
      this.users.set(owner, u);
    } else if (login) {
      u.lastLoginAt = now;
      u.loginCount++;
    }
    return structuredClone(u);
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
}
