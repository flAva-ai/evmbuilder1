import { randomUUID } from "node:crypto";
import type { FeedbackDoc, FlowDb } from "./flow-db";
import { HttpError } from "./flows-service";
import { normalizeEmail } from "./email-auth";
import { allow } from "./rate-limit";

export const FEEDBACK_KINDS = ["bug", "idea", "question", "praise"] as const;
export const MAX_FEEDBACK = 2000;

export interface FeedbackInput {
  kind?: unknown;
  message?: unknown;
  contact?: unknown;
  page?: unknown;
  family?: unknown;
  /** Hidden field real people never fill in; bots do. */
  website?: unknown;
}

/** Checks and stores one message. Returns false when it was silently dropped as spam. */
export async function submitFeedback(db: FlowDb, input: FeedbackInput, ctx: { owner: string | null; ip: string; userAgent: string }, now = Date.now()): Promise<boolean> {
  if (typeof input.website === "string" && input.website.trim()) return false; // pretend it worked
  if (!allow(`fb-ip:${ctx.ip}`, 6, 3_600_000, now) || (ctx.owner && !allow(`fb-user:${ctx.owner}`, 15, 86_400_000, now))) throw new HttpError(429, "You've sent a lot of feedback in a short time. Please try again later.");
  const kind = FEEDBACK_KINDS.find((k) => k === input.kind);
  if (!kind) throw new HttpError(400, "Pick what kind of feedback this is.");
  const message = typeof input.message === "string" ? input.message.trim() : "";
  if (message.length < 5) throw new HttpError(400, "Tell us a little more (at least a few words).");
  if (message.length > MAX_FEEDBACK) throw new HttpError(400, `Please keep it under ${MAX_FEEDBACK.toLocaleString("en-US")} characters.`);
  let contact: string | null = null;
  if (typeof input.contact === "string" && input.contact.trim()) {
    contact = normalizeEmail(input.contact);
    if (!contact) throw new HttpError(400, "That email address doesn't look right. Leave it empty if you'd rather not be contacted.");
  }
  const page = typeof input.page === "string" && input.page.startsWith("/") ? input.page.split(/[?#]/)[0].slice(0, 100) : "/";
  const family = input.family === "evm" || input.family === "solana" ? input.family : null;
  const doc: FeedbackDoc = { _id: randomUUID(), kind, message, contact, owner: ctx.owner, page, family, userAgent: ctx.userAgent.slice(0, 200), status: "new", createdAt: now };
  await db.insertFeedback(doc);
  return true;
}
