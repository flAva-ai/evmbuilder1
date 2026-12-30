import { randomBytes } from "node:crypto";
import type { CodeDoc, FlowDb } from "./flow-db";
import { HttpError } from "./flows-service";
import { effectivePlan } from "./plans";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L, so a code read aloud or from a screenshot is hard to mistype
const DAY = 86_400_000;

/** FLAVA-XXXX-XXXX-XXXX: 12 random characters, about 60 bits. */
export function generateCode(): string {
  const b = randomBytes(12);
  const chars = Array.from(b, (x) => ALPHABET[x % ALPHABET.length]).join("");
  return `FLAVA-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

/** What someone typed, tidied into the stored form. Generated codes work with or without dashes and in any case. */
export function normalizeCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let c = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (/^FLAVA[A-Z0-9]{12}$/.test(c)) c = `FLAVA-${c.slice(5, 9)}-${c.slice(9, 13)}-${c.slice(13, 17)}`;
  return /^[A-Z0-9][A-Z0-9-]{3,39}$/.test(c) ? c : null;
}

export interface NewCodes {
  days: unknown;
  maxUses?: unknown;
  expiresInDays?: unknown;
  note?: unknown;
  count?: unknown;
  code?: unknown;
}

const whole = (v: unknown, what: string, min: number, max: number): number => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${what} must be a whole number from ${min} to ${max}.`);
  return n;
};

/** Admin: makes one custom code or up to 100 generated ones. */
export async function createCodes(db: FlowDb, input: NewCodes, by: string, now = Date.now()): Promise<CodeDoc[]> {
  const days = whole(input.days, "Days of Pro", 1, 3650);
  const maxUses = input.maxUses === undefined || input.maxUses === "" ? 1 : whole(input.maxUses, "Uses", 1, 1_000_000);
  const expiresAt = input.expiresInDays === undefined || input.expiresInDays === null || input.expiresInDays === "" ? null : now + whole(input.expiresInDays, "Expires after (days)", 1, 3650) * DAY;
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 100) : "";
  const custom = typeof input.code === "string" && input.code.trim() ? normalizeCode(input.code) : null;
  if (typeof input.code === "string" && input.code.trim() && !custom) throw new HttpError(400, "A custom code can use letters, numbers and dashes, 4 to 40 characters.");
  const count = custom ? 1 : input.count === undefined || input.count === "" ? 1 : whole(input.count, "How many codes", 1, 100);
  const out: CodeDoc[] = [];
  for (let i = 0; i < count; i++) {
    for (let tries = 0; ; tries++) {
      const doc: CodeDoc = { _id: custom ?? generateCode(), days, maxUses, uses: 0, redeemedBy: [], expiresAt, disabled: false, note, createdBy: by, createdAt: now };
      if (await db.insertCode(doc)) {
        out.push(doc);
        break;
      }
      if (custom) throw new HttpError(409, "That code already exists.");
      if (tries > 5) throw new HttpError(500, "Couldn't make a unique code. Try again.");
    }
  }
  return out;
}

const REFUSALS = {
  unknown: [400, "That code isn't valid."],
  disabled: [400, "That code isn't valid."],
  expired: [410, "That code has expired."],
  used_up: [410, "That code has already been used the maximum number of times."],
  already_used: [409, "You've already used that code."],
} as const;

/** Spends a code for this account and extends their Pro by its days (stacking on top of any Pro time they still have). */
export async function redeemProCode(db: FlowDb, owner: string, raw: unknown, now = Date.now()): Promise<{ plan: "pro"; planUntil: number; days: number }> {
  const code = normalizeCode(raw);
  if (!code) throw new HttpError(400, "Enter the code exactly as you were given it.");
  const user = await db.upsertUser(owner, now, false);
  if (user.plan === "pro" && user.stripeSubscriptionId && effectivePlan(user, now) === "pro") throw new HttpError(409, "You already have a Pro subscription, so there's nothing to add. Keep the code for later.", "has_subscription");
  if (user.plan === "pro" && user.planUntil === null) throw new HttpError(409, "Your Pro plan has no end date, so there's nothing to add.", "no_end_date");
  const r = await db.redeemCode(code, owner, now);
  if (!r.ok) {
    const [status, msg] = REFUSALS[r.reason];
    throw new HttpError(status, msg, `code_${r.reason}`);
  }
  const base = effectivePlan(user, now) === "pro" && user.planUntil && user.planUntil > now ? user.planUntil : now;
  const planUntil = base + r.code.days * DAY;
  let ok = false;
  try {
    ok = await db.setPlan(owner, "pro", planUntil);
  } finally {
    if (!ok) await db.releaseCode(code, owner); // never keep a use for a plan the person didn't get
  }
  if (!ok) throw new HttpError(500, "Couldn't apply the code. Nothing was used; try again.");
  return { plan: "pro", planUntil, days: r.code.days };
}
