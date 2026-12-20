import { MongoClient, type Collection } from "mongodb";
import type { BillingUpdate, EventDoc, FlowDb, FlowDoc, NonceDoc, Plan, UsageDoc, UsageRow, UserDoc } from "./flow-db";
import { NONCE_TTL_SECONDS, memoryDbEnabled } from "./config";
import { MemoryFlowDb } from "./memory-db";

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
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
    const p = client
      .connect()
      .then(async () => {
        const d = client.db(process.env.MONGODB_DB || "avalanche_flow_builder");
        const db = new MongoFlowDb(d.collection<FlowDoc>("flows"), d.collection<NonceDoc>("authNonces"), d.collection<UserDoc>("users"), d.collection<UsageDoc>("usage"), d.collection<EventDoc>("events"));
        await db.ensureIndexes();
        return db;
      })
      .catch((e) => {
        globalForMongo.__afbMongo = undefined; // let the next request retry
        throw e;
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
}
