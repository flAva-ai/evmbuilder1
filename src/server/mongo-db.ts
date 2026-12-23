import { MongoClient, type Collection } from "mongodb";
import type { AlertDoc, MonitorDoc, BillingUpdate, EventDoc, FlowDb, FlowDoc, NonceDoc, Plan, UsageDoc, UsageRow, UserDoc } from "./flow-db";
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
        const db = new MongoFlowDb(d.collection<FlowDoc>("flows"), d.collection<NonceDoc>("authNonces"), d.collection<UserDoc>("users"), d.collection<UsageDoc>("usage"), d.collection<EventDoc>("events"), d.collection<MonitorDoc>("monitors"), d.collection<AlertDoc>("alerts"));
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
    await this.monitors.createIndex({ enabled: 1, "state.lastRunAt": 1 });
    await this.alerts.createIndex({ owner: 1, at: -1 });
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
    const set = login ? { lastLoginAt: now } : {};
    const doc = await this.users.findOneAndUpdate(
      { _id: owner },
      {
        $setOnInsert: { family: solana ? "solana" : "evm", address: solana ? owner.slice(4) : owner, plan: "free", planUntil: null, createdAt: now, ...(login ? {} : { lastLoginAt: now, loginCount: 0 }) },
        ...(login ? { $set: set, $inc: { loginCount: 1 } } : {}),
      } as never,
      { upsert: true, returnDocument: "after" },
    );
    return doc as UserDoc;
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
}
