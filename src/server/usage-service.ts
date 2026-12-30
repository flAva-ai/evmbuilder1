import { randomUUID } from "node:crypto";
import type { FlowDb, UsageDoc } from "./flow-db";
import { HttpError } from "./flows-service";
import { GRACE_MS } from "./stripe";
import { loadSettings } from "./settings";
import { effectivePlan, monthStart, nextMonthStart, type Feature, FEATURES } from "./plans";

/**
 * Checks the owner's monthly allowance for a feature before the work runs. Throws 402 when it's used up.
 * Returns what the caller needs to log the call. (Counting is not atomic across simultaneous requests, so a
 * burst can overshoot a limit by a few calls. Fine for quotas; not for hard billing guarantees.)
 */
export async function checkQuota(db: FlowDb, owner: string, feature: Feature, now = Date.now()) {
  const user = await db.upsertUser(owner, now, false);
  if (user.suspended) throw new HttpError(403, "This account has been suspended.", "suspended");
  const plan = effectivePlan(user, now);
  const limit = (await loadSettings(db, now)).limits[plan][feature];
  if (limit !== null) {
    const used = await db.countUsage(owner, feature, monthStart(now));
    if (used >= limit) {
      throw new HttpError(
        402,
        plan === "free"
          ? `You've used all ${limit} ${FEATURES[feature].toLowerCase()} on the free plan this month. It resets on ${new Date(nextMonthStart(now)).toISOString().slice(0, 10)}.`
          : `You've reached this month's limit of ${limit} ${FEATURES[feature].toLowerCase()}.`,
        "quota_exceeded",
        { feature, limit, used, plan, resetsAt: nextMonthStart(now) },
      );
    }
  }
  return { plan };
}

/** Best effort: a logging problem must never fail the user's request. */
export async function recordUsage(db: FlowDb, owner: string, feature: Feature, status: number, ms: number, meta?: UsageDoc["meta"]) {
  try {
    await db.insertUsage({ _id: randomUUID(), owner, feature, at: Date.now(), status, ms: Math.round(ms), ...(meta ? { meta } : {}) });
  } catch (e) {
    console.error("usage log failed", e);
  }
}

/** The numbers shown to the user: this month's use against their plan. */
export async function usageSummary(db: FlowDb, owner: string, now = Date.now()) {
  const user = await db.upsertUser(owner, now, false);
  const plan = effectivePlan(user, now);
  const limits = (await loadSettings(db, now)).limits[plan];
  const used = await db.usageByFeature(owner, monthStart(now));
  return {
    plan,
    // The date the paid period really ends (the stored date includes the grace period for subscriptions).
    planUntil: user.plan === "pro" && user.planUntil ? (user.stripeSubscriptionId ? user.planUntil - GRACE_MS : user.planUntil) : null,
    canManageBilling: !!user.stripeCustomerId,
    cancelAtPeriodEnd: !!user.cancelAtPeriodEnd,
    resetsAt: nextMonthStart(now),
    features: (Object.keys(FEATURES) as Feature[]).map((f) => ({ feature: f, label: FEATURES[f], used: used[f] ?? 0, limit: limits[f] })),
  };
}
