import { MongoClient, type Collection } from "mongodb";
<<<<<<< HEAD
<<<<<<< HEAD
import type { AlertDoc, DeploymentDoc, MonitorDoc, BillingUpdate, EventDoc, FlowDb, FlowDoc, NonceDoc, Plan, UsageDoc, UsageRow, UserDoc, TeamDoc, TeamMemberDoc, TeamInviteDoc, TeamItemDoc, TeamItemSummary, TeamEventDoc, SettingsDoc, CodeDoc, FeedbackDoc, AdDoc } from "./flow-db";
=======
import type { AlertDoc, DeploymentDoc, MonitorDoc, BillingUpdate, EventDoc, FlowDb, FlowDoc, NonceDoc, Plan, UsageDoc, UsageRow, UserDoc, TeamDoc, TeamMemberDoc, TeamInviteDoc, TeamItemDoc, TeamItemSummary, TeamEventDoc, SettingsDoc, CodeDoc, FeedbackDoc } from "./flow-db";
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
import type { AlertDoc, DeploymentDoc, MonitorDoc, BillingUpdate, EventDoc, FlowDb, FlowDoc, NonceDoc, Plan, UsageDoc, UsageRow, UserDoc, TeamDoc, TeamMemberDoc, TeamInviteDoc, TeamItemDoc, TeamItemSummary, TeamEventDoc, SettingsDoc, CodeDoc, FeedbackDoc } from "./flow-db";
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
import { NONCE_TTL_SECONDS, memoryDbEnabled } from "./config";
import { MemoryFlowDb } from "./memory-db";
import { HttpError } from "./flows-service";

/** Turns a MongoDB failure into a plain instruction. Never includes the connection string or password. */
export function explainMongoError(e: unknown): string {
  const err = e as { name?: string; code?: number | string; message?: string; codeName?: string };
  const text = `${err?.name ?? ""} ${err?.codeName ?? ""} ${err?.message ?? ""}`;
  let why: string;
  if (/bad auth|AuthenticationFailed|authentication failed/i.test(text) || err?.code === 18)
    why = "MongoDB rejected the username or password in MONGODB_URI. Check the database user in Atlas (Database Access) and that the password in the URI is current. If it has symbols like @ : / ? # then URL-encode them, or use a password with letters and digits only.";
  else if (/not authorized|Unauthorized|requires authentication/i.test(text) || err?.code === 13)
    why = "The database user can connect but isn't allowed to read and write. In Atlas, Database Access, give it the 'readWriteAnyDatabase' role (or read/write on this database).";
  else if (/ENOTFOUND|querySrv|EBADNAME|getaddrinfo/i.test(text))
    why = "That cluster address couldn't be found. Copy the connection string again from Atlas (Connect, Drivers) and check for typos.";
  else if (/Invalid scheme|Invalid connection string|MongoParseError|URI must|must be a string|Invalid URI|escaped/i.test(text) || err?.name === "MongoParseError")
    why = "MONGODB_URI isn't a valid connection string. It should start with mongodb+srv:// or mongodb://, with no quotes or spaces around it, and any special characters in the password URL-encoded.";
  else if (/ServerSelection|timed out|ETIMEDOUT|ECONNREFUSED|ECONNRESET|Topology|SSL|TLS|whitelist|ReplicaSetNoPrimary/i.test(text) || err?.name === "MongoServerSelectionError" || err?.name === "MongoNetworkError")
    why = "Couldn't reach MongoDB. In Atlas, open Network Access and allow 0.0.0.0/0 (Vercel's addresses change, so a fixed list won't work), and check the cluster isn't paused.";
  else why = "Couldn't connect to MongoDB. Check the Vercel function logs for the exact error.";
  return `The database connection failed. ${why}`;
}

const globalForMongo = globalThis as unknown as { __afbMongo?: Promise<FlowDb>; __afbMem?: MemoryFlowDb };

/** One shared connection per server process (also across dev hot reloads). */
export function getDb(): Promise<FlowDb> {
  if (memoryDbEnabled()) {
    globalForMongo.__afbMem ??= new MemoryFlowDb();
    return Promise.resolve(globalForMongo.__afbMem);
  }
  if (!globalForMongo.__afbMongo) {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("MONGODB_URI is not set.");
    let client: MongoClient;
    try {
      client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
    } catch (e) {
      throw new HttpError(503, explainMongoError(e)); // a malformed URI throws right here
    }
    const p = client
      .connect()
      .then(async () => {
        const d = client.db(process.env.MONGODB_DB || "avalanche_flow_builder");
<<<<<<< HEAD
<<<<<<< HEAD
        const db = new MongoFlowDb(d.collection<FlowDoc>("flows"), d.collection<NonceDoc>("authNonces"), d.collection<UserDoc>("users"), d.collection<UsageDoc>("usage"), d.collection<EventDoc>("events"), d.collection<MonitorDoc>("monitors"), d.collection<AlertDoc>("alerts"), d.collection<DeploymentDoc>("deployments"), d.collection<TeamDoc>("teams"), d.collection<TeamMemberDoc>("teamMembers"), d.collection<TeamInviteDoc>("teamInvites"), d.collection<TeamItemDoc>("teamItems"), d.collection<TeamEventDoc>("teamEvents"), d.collection<SettingsDoc>("settings"), d.collection<CodeDoc>("proCodes"), d.collection<FeedbackDoc>("feedback"), d.collection<AdDoc>("ads"));
=======
        const db = new MongoFlowDb(d.collection<FlowDoc>("flows"), d.collection<NonceDoc>("authNonces"), d.collection<UserDoc>("users"), d.collection<UsageDoc>("usage"), d.collection<EventDoc>("events"), d.collection<MonitorDoc>("monitors"), d.collection<AlertDoc>("alerts"), d.collection<DeploymentDoc>("deployments"), d.collection<TeamDoc>("teams"), d.collection<TeamMemberDoc>("teamMembers"), d.collection<TeamInviteDoc>("teamInvites"), d.collection<TeamItemDoc>("teamItems"), d.collection<TeamEventDoc>("teamEvents"), d.collection<SettingsDoc>("settings"), d.collection<CodeDoc>("proCodes"), d.collection<FeedbackDoc>("feedback"));
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
        const db = new MongoFlowDb(d.collection<FlowDoc>("flows"), d.collection<NonceDoc>("authNonces"), d.collection<UserDoc>("users"), d.collection<UsageDoc>("usage"), d.collection<EventDoc>("events"), d.collection<MonitorDoc>("monitors"), d.collection<AlertDoc>("alerts"), d.collection<DeploymentDoc>("deployments"), d.collection<TeamDoc>("teams"), d.collection<TeamMemberDoc>("teamMembers"), d.collection<TeamInviteDoc>("teamInvites"), d.collection<TeamItemDoc>("teamItems"), d.collection<TeamEventDoc>("teamEvents"), d.collection<SettingsDoc>("settings"), d.collection<CodeDoc>("proCodes"), d.collection<FeedbackDoc>("feedback"));
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
        await db.ensureIndexes();
        return db;
      })
      .catch((e) => {
        globalForMongo.__afbMongo = undefined; // let the next request retry
        console.error("MongoDB connection failed:", (e as Error)?.name, (e as Error)?.message?.replace(/mongodb(\+srv)?:\/\/\S+/gi, "mongodb://…"));
        throw new HttpError(503, explainMongoError(e));
      });
    globalForMongo.__afbMongo = p;
  }
  return globalForMongo.__afbMongo;
}

export class MongoFlowDb implements FlowDb {
  constructor(
    private flows: Collection<FlowDoc>,
    private nonces: Collection<NonceDoc>,
    private users: Collection<UserDoc>,
    private usage: Collection<UsageDoc>,
    private events: Collection<EventDoc>,
    private monitors: Collection<MonitorDoc>,
    private alerts: Collection<AlertDoc>,
    private deployments: Collection<DeploymentDoc>,
    private teams: Collection<TeamDoc>,
    private teamMembers: Collection<TeamMemberDoc>,
    private teamInvites: Collection<TeamInviteDoc>,
    private teamItems: Collection<TeamItemDoc>,
    private teamEvents: Collection<TeamEventDoc>,
    private settings: Collection<SettingsDoc>,
    private codes: Collection<CodeDoc>,
    private feedback: Collection<FeedbackDoc>,
<<<<<<< HEAD
<<<<<<< HEAD
    private ads: Collection<AdDoc>,
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
  ) {}

  async ensureIndexes() {
    await this.flows.createIndex({ owner: 1, updatedAt: -1 });
    // Mongo removes old nonces itself; the service also checks the age.
    await this.nonces.createIndex({ createdAtDate: 1 }, { expireAfterSeconds: NONCE_TTL_SECONDS * 2 }).catch(() => undefined);
    await this.users.createIndex({ lastLoginAt: -1 });
    await this.users.createIndex({ stripeCustomerId: 1 }, { sparse: true });
    await this.usage.createIndex({ owner: 1, feature: 1, at: -1 });
    await this.usage.createIndex({ at: -1 });
    await this.events.createIndex({ at: -1 });
    await this.events.createIndex({ kind: 1, at: -1 });
    await this.monitors.createIndex({ owner: 1, createdAt: -1 });
    await this.deployments.createIndex({ owner: 1, createdAt: -1 });
    await this.deployments.createIndex({ owner: 1, family: 1, network: 1, address: 1 });
    await this.monitors.createIndex({ enabled: 1, "state.lastRunAt": 1 });
    await this.alerts.createIndex({ owner: 1, at: -1 });
    await this.teamMembers.createIndex({ member: 1 });
    await this.teamMembers.createIndex({ teamId: 1 });
    await this.teamInvites.createIndex({ teamId: 1 });
    await this.teamItems.createIndex({ teamId: 1, createdAt: -1 });
    await this.teams.createIndex({ createdBy: 1 });
    await this.teamEvents.createIndex({ teamId: 1, at: -1 });
    await this.feedback.createIndex({ createdAt: -1 });
  }

  async listFlows(owner: string) {
    return this.flows
      .find({ owner }, { projection: { title: 1, nodeCount: 1, updatedAt: 1 } })
      .sort({ updatedAt: -1 })
      .limit(500)
      .toArray() as Promise<{ _id: string; title: string; nodeCount: number; updatedAt: number }[]>;
  }

  getFlow(owner: string, id: string) {
    return this.flows.findOne({ _id: id, owner });
  }

  countFlows(owner: string) {
    return this.flows.countDocuments({ owner });
  }

  async insertFlow(doc: FlowDoc) {
    await this.flows.insertOne(doc);
  }

  async updateFlow(owner: string, id: string, patch: Partial<FlowDoc>) {
    const res = await this.flows.updateOne({ _id: id, owner }, { $set: patch });
    return res.matchedCount > 0;
  }

  async deleteFlow(owner: string, id: string) {
    const res = await this.flows.deleteOne({ _id: id, owner });
    return res.deletedCount > 0;
  }

  async insertNonce(doc: NonceDoc) {
    await this.nonces.insertOne({ ...doc, createdAtDate: new Date(doc.createdAt) } as NonceDoc);
  }

  async takeNonce(id: string) {
    return this.nonces.findOneAndDelete({ _id: id });
  }

  async upsertUser(owner: string, now: number, login: boolean) {
    const solana = owner.startsWith("sol:");
    const mail = owner.startsWith("mail:");
    const set = login ? { lastLoginAt: now } : {};
    const doc = await this.users.findOneAndUpdate(
      { _id: owner },
      {
        $setOnInsert: { family: mail ? "email" : solana ? "solana" : "evm", address: mail ? owner.slice(5) : solana ? owner.slice(4) : owner, plan: "free", planUntil: null, createdAt: now, ...(login ? {} : { lastLoginAt: now, loginCount: 0 }) },
        ...(login ? { $set: set, $inc: { loginCount: 1 } } : {}),
      } as never,
      { upsert: true, returnDocument: "after" },
    );
    return doc as UserDoc;
  }

  async setUserFlags(owner: string, flags: { admin?: boolean; suspended?: boolean }) {
    const set: Record<string, boolean> = {};
    if (flags.admin !== undefined) set.admin = flags.admin;
    if (flags.suspended !== undefined) set.suspended = flags.suspended;
    if (!Object.keys(set).length) return (await this.users.countDocuments({ _id: owner })) > 0;
    const res = await this.users.updateOne({ _id: owner }, { $set: set });
    return res.matchedCount > 0;
  }
  getSettings() {
    return this.settings.findOne({ _id: "settings" });
  }
  async putSettings(doc: SettingsDoc) {
    await this.settings.replaceOne({ _id: "settings" }, doc, { upsert: true });
  }
  async insertCode(doc: CodeDoc) {
    try {
      await this.codes.insertOne(doc);
      return true;
    } catch (e) {
      if ((e as { code?: number })?.code === 11000) return false;
      throw e;
    }
  }
  getCode(code: string) {
    return this.codes.findOne({ _id: code });
  }
  listCodes(limit: number) {
    return this.codes.find({}).sort({ createdAt: -1 }).limit(limit).toArray();
  }
  async setCodeDisabled(code: string, disabled: boolean) {
    const res = await this.codes.updateOne({ _id: code }, { $set: { disabled } });
    return res.matchedCount > 0;
  }
  async redeemCode(code: string, owner: string, now: number) {
    // One atomic update checks every rule, so two people (or one person twice) can't overspend a code.
    const won = await this.codes.findOneAndUpdate(
      { _id: code, disabled: false, redeemedBy: { $ne: owner }, $and: [{ $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] }, { $expr: { $lt: ["$uses", "$maxUses"] } }] },
      { $inc: { uses: 1 }, $push: { redeemedBy: owner } },
      { returnDocument: "after" },
    );
    if (won) return { ok: true as const, code: won };
    const c = await this.codes.findOne({ _id: code });
    if (!c) return { ok: false as const, reason: "unknown" as const };
    if (c.disabled) return { ok: false as const, reason: "disabled" as const };
    if (c.expiresAt !== null && c.expiresAt <= now) return { ok: false as const, reason: "expired" as const };
    if (c.redeemedBy.includes(owner)) return { ok: false as const, reason: "already_used" as const };
    return { ok: false as const, reason: "used_up" as const };
  }
  async releaseCode(code: string, owner: string) {
    await this.codes.updateOne({ _id: code, redeemedBy: owner }, { $inc: { uses: -1 }, $pull: { redeemedBy: owner } });
  }
<<<<<<< HEAD
<<<<<<< HEAD
  async insertAd(doc: AdDoc) {
    await this.ads.insertOne(doc);
  }
  getAd(id: string) {
    return this.ads.findOne({ _id: id });
  }
  listAds(limit: number) {
    return this.ads.find({}).sort({ createdAt: -1 }).limit(limit).toArray();
  }
  async updateAd(id: string, fields: Partial<AdDoc>) {
    return (await this.ads.updateOne({ _id: id }, { $set: fields })).matchedCount > 0;
  }
  async deleteAd(id: string) {
    return (await this.ads.deleteOne({ _id: id })).deletedCount > 0;
  }
  async bumpAd(id: string, field: "impressions" | "clicks") {
    await this.ads.updateOne({ _id: id }, { $inc: { [field]: 1 } });
  }
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
  async insertFeedback(doc: FeedbackDoc) {
    await this.feedback.insertOne(doc);
  }
  listFeedback(limit: number) {
    return this.feedback.find({}).sort({ createdAt: -1 }).limit(limit).toArray();
  }
  async setFeedbackStatus(id: string, status: "new" | "done") {
    return (await this.feedback.updateOne({ _id: id }, { $set: { status } })).matchedCount > 0;
  }
  async deleteFeedback(id: string) {
    return (await this.feedback.deleteOne({ _id: id })).deletedCount > 0;
  }
  listTeams(limit: number) {
    return this.teams.find({}).sort({ createdAt: -1 }).limit(limit).toArray();
  }
  getUser(owner: string) {
    return this.users.findOne({ _id: owner });
  }

  async setPlan(owner: string, plan: Plan, planUntil: number | null) {
    const res = await this.users.updateOne({ _id: owner }, { $set: { plan, planUntil: plan === "free" ? null : planUntil } });
    return res.matchedCount > 0;
  }

  async applyBilling(owner: string, b: BillingUpdate) {
    const set: Record<string, unknown> = { plan: b.plan, planUntil: b.plan === "free" ? null : b.planUntil, billingEventAt: b.eventAt };
    if (b.customerId) set.stripeCustomerId = b.customerId;
    if (b.subscriptionId) set.stripeSubscriptionId = b.subscriptionId;
    if (b.cancelAtPeriodEnd !== undefined) set.cancelAtPeriodEnd = b.cancelAtPeriodEnd;
    const res = await this.users.updateOne({ _id: owner, $or: [{ billingEventAt: { $exists: false } }, { billingEventAt: { $lte: b.eventAt } }] }, { $set: set });
    return res.matchedCount > 0;
  }

  findUserByCustomer(customerId: string) {
    return this.users.findOne({ stripeCustomerId: customerId });
  }

  listUsers(limit: number) {
    return this.users.find({}).sort({ lastLoginAt: -1 }).limit(limit).toArray();
  }

  async insertUsage(doc: UsageDoc) {
    await this.usage.insertOne(doc);
  }

  countUsage(owner: string, feature: string, since: number) {
    return this.usage.countDocuments({ owner, feature, at: { $gte: since }, status: { $gte: 200, $lt: 300 } });
  }

  async usageByFeature(owner: string, since: number) {
    const rows = await this.usage
      .aggregate<{ _id: string; n: number }>([
        { $match: { owner, at: { $gte: since }, status: { $gte: 200, $lt: 300 } } },
        { $group: { _id: "$feature", n: { $sum: 1 } } },
      ])
      .toArray();
    return Object.fromEntries(rows.map((r) => [r._id, r.n]));
  }

  async usageReport(since: number) {
    const rows = await this.usage
      .aggregate<{ _id: { owner: string; feature: string }; ok: number; errors: number; lastAt: number; usd: number }>([
        { $match: { at: { $gte: since } } },
        {
          $group: {
            _id: { owner: "$owner", feature: "$feature" },
            ok: { $sum: { $cond: [{ $and: [{ $gte: ["$status", 200] }, { $lt: ["$status", 300] }] }, 1, 0] } },
            errors: { $sum: { $cond: [{ $and: [{ $gte: ["$status", 200] }, { $lt: ["$status", 300] }] }, 0, 1] } },
            lastAt: { $max: "$at" },
            usd: { $sum: { $ifNull: ["$meta.usd", 0] } },
          },
        },
        { $limit: 20000 },
      ])
      .toArray();
    return rows.map((r): UsageRow => ({ owner: r._id.owner, feature: r._id.feature, ok: r.ok, errors: r.errors, lastAt: r.lastAt, usd: r.usd }));
  }

  usageEvents(opts: { since?: number; owner?: string; limit: number }) {
    const q: Record<string, unknown> = {};
    if (opts.since) q.at = { $gte: opts.since };
    if (opts.owner) q.owner = opts.owner;
    return this.usage.find(q).sort({ at: -1 }).limit(opts.limit).toArray();
  }

  async insertEvent(doc: EventDoc) {
    await this.events.insertOne(doc);
  }

  eventsSince(since: number, limit: number) {
    return this.events.find({ at: { $gte: since } }).sort({ at: -1 }).limit(limit).toArray();
  }

  listDeployments(owner: string) {
    return this.deployments.find({ owner }).sort({ createdAt: -1 }).limit(500).toArray();
  }
  countDeployments(owner: string) {
    return this.deployments.countDocuments({ owner });
  }
  async insertDeployment(doc: DeploymentDoc) {
    const filter: Record<string, unknown> = { owner: doc.owner, family: doc.family, network: doc.network, address: doc.family === "evm" ? doc.address.toLowerCase() : doc.address };
    if (doc.chainId !== undefined) filter.chainId = doc.chainId;
    const existing = await this.deployments.findOne(filter);
    if (existing) return existing;
    const stored = { ...doc, address: doc.family === "evm" ? doc.address.toLowerCase() : doc.address };
    await this.deployments.insertOne(stored);
    return stored;
  }
  async updateDeployment(owner: string, id: string, patch: Partial<DeploymentDoc>) {
    const res = await this.deployments.updateOne({ _id: id, owner }, { $set: patch });
    return res.matchedCount > 0;
  }
  async deleteDeployment(owner: string, id: string) {
    const res = await this.deployments.deleteOne({ _id: id, owner });
    return res.deletedCount > 0;
  }
  listMonitors(owner: string) {
    return this.monitors.find({ owner }).sort({ createdAt: -1 }).limit(200).toArray();
  }
  getMonitor(owner: string, id: string) {
    return this.monitors.findOne({ _id: id, owner });
  }
  countMonitors(owner: string) {
    return this.monitors.countDocuments({ owner });
  }
  async insertMonitor(doc: MonitorDoc) {
    await this.monitors.insertOne(doc);
  }
  async updateMonitor(owner: string, id: string, patch: Partial<MonitorDoc>) {
    const res = await this.monitors.updateOne({ _id: id, owner }, { $set: patch });
    return res.matchedCount > 0;
  }
  async deleteMonitor(owner: string, id: string) {
    const res = await this.monitors.deleteOne({ _id: id, owner });
    return res.deletedCount > 0;
  }
  dueMonitors(limit: number) {
    return this.monitors.find({ enabled: true }).sort({ "state.lastRunAt": 1 }).limit(limit).toArray();
  }
  async insertAlert(doc: AlertDoc) {
    await this.alerts.insertOne(doc);
  }
  listAlerts(owner: string, limit: number) {
    return this.alerts.find({ owner }).sort({ at: -1 }).limit(limit).toArray();
  }

  async insertTeam(team: TeamDoc, admin: TeamMemberDoc) {
    await this.teams.insertOne(team);
    await this.teamMembers.insertOne(admin);
  }
  getTeam(id: string) {
    return this.teams.findOne({ _id: id });
  }
  async deleteTeam(id: string) {
    await Promise.all([this.teamMembers.deleteMany({ teamId: id }), this.teamInvites.deleteMany({ teamId: id }), this.teamItems.deleteMany({ teamId: id }), this.teamEvents.deleteMany({ teamId: id })]);
    await this.teams.deleteOne({ _id: id });
  }
  async listMemberships(member: string) {
    const rows = await this.teamMembers.find({ member }).limit(200).toArray();
    if (!rows.length) return [];
    const teams = await this.teams.find({ _id: { $in: rows.map((r) => r.teamId) } }).toArray();
    const byId = new Map(teams.map((t) => [t._id, t]));
    return rows.flatMap((r) => (byId.has(r.teamId) ? [{ team: byId.get(r.teamId)!, role: r.role }] : [])).sort((a, b) => b.team.createdAt - a.team.createdAt);
  }
  countTeamsCreatedBy(member: string) {
    return this.teams.countDocuments({ createdBy: member });
  }
  listMembers(teamId: string) {
    return this.teamMembers.find({ teamId }).sort({ addedAt: 1 }).limit(500).toArray();
  }
  getMembership(teamId: string, member: string) {
    return this.teamMembers.findOne({ _id: `${teamId}|${member}` });
  }
  async putMember(doc: TeamMemberDoc) {
    await this.teamMembers.replaceOne({ _id: doc._id }, doc, { upsert: true });
  }
  async removeMember(teamId: string, member: string) {
    return (await this.teamMembers.deleteOne({ _id: `${teamId}|${member}` })).deletedCount === 1;
  }
  async insertInvite(doc: TeamInviteDoc) {
    await this.teamInvites.insertOne(doc);
  }
  async takeInvite(code: string, now: number) {
    const v = await this.teamInvites.findOneAndDelete({ _id: code });
    return v && v.expiresAt > now ? v : null;
  }
  listInvites(teamId: string, now: number) {
    return this.teamInvites.find({ teamId, expiresAt: { $gt: now } }).sort({ createdAt: -1 }).limit(100).toArray();
  }
  async deleteInvite(teamId: string, code: string) {
    return (await this.teamInvites.deleteOne({ _id: code, teamId })).deletedCount === 1;
  }
  async addTeamEvent(doc: TeamEventDoc) {
    await this.teamEvents.insertOne(doc);
    const old = await this.teamEvents.find({ teamId: doc.teamId }, { projection: { _id: 1 } }).sort({ at: -1 }).skip(200).limit(50).toArray();
    if (old.length) await this.teamEvents.deleteMany({ _id: { $in: old.map((o) => o._id) } });
  }
  listTeamEvents(teamId: string, limit: number) {
    return this.teamEvents.find({ teamId }).sort({ at: -1 }).limit(limit).toArray();
  }
  async insertItem(doc: TeamItemDoc) {
    await this.teamItems.insertOne(doc);
  }
  listItems(teamId: string) {
    return this.teamItems.find({ teamId }, { projection: { payload: 0 } }).sort({ createdAt: -1 }).limit(500).toArray() as Promise<TeamItemSummary[]>;
  }
  getItem(teamId: string, id: string) {
    return this.teamItems.findOne({ _id: id, teamId });
  }
  countItems(teamId: string) {
    return this.teamItems.countDocuments({ teamId });
  }
  async deleteItem(teamId: string, id: string) {
    return (await this.teamItems.deleteOne({ _id: id, teamId })).deletedCount === 1;
  }
}
