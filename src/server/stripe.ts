import { createHmac, timingSafeEqual } from "node:crypto";
import { HttpError } from "./flows-service";
import type { BillingUpdate, FlowDb } from "./flow-db";

/** Payments are optional: without these three env vars the site runs and upgrading just says it isn't switched on. */
export function stripeConfig() {
  const key = process.env.STRIPE_SECRET_KEY;
  const price = process.env.STRIPE_PRICE_PRO;
  const webhook = process.env.STRIPE_WEBHOOK_SECRET;
  return key && price && webhook ? { key, price, webhook, base: process.env.STRIPE_API_BASE || "https://api.stripe.com" } : null;
}
export const paymentsEnabled = () => stripeConfig() !== null;

/** After a paid period ends, Pro stays on this long so a late or missed renewal webhook doesn't cut someone off mid-work. */
export const GRACE_MS = 3 * 86400_000;

async function stripePost<T>(path: string, form: Record<string, string>): Promise<T> {
  const cfg = stripeConfig();
  if (!cfg) throw new HttpError(503, "Payments aren't switched on yet.", "payments_disabled");
  let res: Response;
  try {
    res = await fetch(`${cfg.base}/v1/${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.key}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new HttpError(502, "Couldn't reach the payment provider. Try again in a moment.");
  }
  const json = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!res.ok || !json) {
    console.error("stripe error", path, res.status, json?.error?.message);
    throw new HttpError(502, "The payment provider refused that request. Try again, or contact support.");
  }
  return json;
}

export async function createCheckout(owner: string, customerId: string | undefined, origin: string): Promise<string> {
  const cfg = stripeConfig();
  if (!cfg) throw new HttpError(503, "Payments aren't switched on yet.", "payments_disabled");
  const form: Record<string, string> = {
    mode: "subscription",
    "line_items[0][price]": cfg.price,
    "line_items[0][quantity]": "1",
    client_reference_id: owner,
    "metadata[owner]": owner,
    "subscription_data[metadata][owner]": owner,
    success_url: `${origin}/pricing?upgraded=1`,
    cancel_url: `${origin}/pricing`,
    allow_promotion_codes: "true",
  };
  if (customerId) form.customer = customerId;
  const s = await stripePost<{ url?: string }>("checkout/sessions", form);
  if (!s.url) throw new HttpError(502, "The payment provider didn't return a checkout page.");
  return s.url;
}

export async function createPortal(customerId: string, origin: string): Promise<string> {
  const s = await stripePost<{ url?: string }>("billing_portal/sessions", { customer: customerId, return_url: `${origin}/pricing` });
  if (!s.url) throw new HttpError(502, "The payment provider didn't return the billing page.");
  return s.url;
}

/** Verifies Stripe's `Stripe-Signature` header over the exact bytes received. Throws 400 on any problem. */
export function verifyStripeSignature(raw: string, header: string | null, secret: string, now = Date.now(), toleranceSec = 300): void {
  const bad = () => new HttpError(400, "Invalid signature.");
  if (!header) throw bad();
  let t = 0;
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.split("=");
    if (k === "t") t = Number(v);
    else if (k === "v1" && v) sigs.push(v);
  }
  if (!Number.isFinite(t) || t <= 0 || !sigs.length) throw bad();
  if (Math.abs(now / 1000 - t) > toleranceSec) throw new HttpError(400, "Stale signature.");
  const expected = createHmac("sha256", secret).update(`${t}.${raw}`).digest();
  const ok = sigs.some((s) => {
    const b = Buffer.from(s, "hex");
    return b.length === expected.length && timingSafeEqual(b, expected);
  });
  if (!ok) throw bad();
}

interface StripeEvent {
  id: string;
  type: string;
  created: number;
  data: { object: Record<string, unknown> };
}
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

/** Turns a verified event into a plan change. Returns what happened, for logging and tests. */
export async function handleStripeEvent(db: FlowDb, ev: StripeEvent, now = Date.now()): Promise<string> {
  const o = ev.data?.object ?? {};
  const eventAt = ev.created * 1000;

  if (ev.type === "checkout.session.completed") {
    if (o.mode !== "subscription") return "ignored: not a subscription";
    const owner = str(o.client_reference_id) ?? str((o.metadata as Record<string, unknown> | undefined)?.owner);
    if (!owner) return "ignored: no account on the session";
    await db.upsertUser(owner, now, false);
    // Pro starts now; the subscription event that follows sets the real end of the paid period.
    const ok = await db.applyBilling(owner, { plan: "pro", planUntil: now + 31 * 86400_000 + GRACE_MS, customerId: str(o.customer), subscriptionId: str(o.subscription), eventAt });
    return ok ? `pro: ${owner}` : "ignored: stale";
  }

  if (ev.type.startsWith("customer.subscription.")) {
    const customerId = str(o.customer);
    let owner = str((o.metadata as Record<string, unknown> | undefined)?.owner);
    if (!owner && customerId) owner = (await db.findUserByCustomer(customerId))?._id;
    if (!owner) return "ignored: unknown account";
    const status = str(o.status);
    const items = (o.items as { data?: { current_period_end?: number }[] } | undefined)?.data;
    const periodEnd = (typeof o.current_period_end === "number" ? o.current_period_end : items?.[0]?.current_period_end) ?? 0;
    const live = ev.type !== "customer.subscription.deleted" && (status === "active" || status === "trialing" || status === "past_due");
    const u: BillingUpdate = live
      ? { plan: "pro", planUntil: periodEnd ? periodEnd * 1000 + GRACE_MS : now + 31 * 86400_000 + GRACE_MS, customerId, subscriptionId: str(o.id), cancelAtPeriodEnd: o.cancel_at_period_end === true, eventAt }
      : { plan: "free", planUntil: null, customerId, subscriptionId: str(o.id), cancelAtPeriodEnd: false, eventAt };
    const ok = await db.applyBilling(owner, u);
    return ok ? `${u.plan}: ${owner}` : "ignored: stale";
  }
  return `ignored: ${ev.type}`;
}
