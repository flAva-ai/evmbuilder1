import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { readJson, withUser } from "@/server/http";
import { sendWebhook } from "@/server/monitor";
import { assertPublicHttps } from "@/server/explorer-verify";
import { allow } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Sends a one-line test message so the user knows the webhook works before relying on it. */
export const POST = (req: NextRequest) =>
  withUser(req, async (_db, owner) => {
    if (!allow(`monitor-test:${owner}`, 6, 60_000)) throw new HttpError(429, "Too many tests. Wait a moment.");
    const b = (await readJson(req)) as { webhook?: unknown };
    const url = typeof b.webhook === "string" ? b.webhook.trim().slice(0, 500) : "";
    if (!url) throw new HttpError(400, "Enter a webhook address first.");
    await assertPublicHttps(url, "webhook address");
    const err = await sendWebhook(url, { text: "[Flava] Test alert: your webhook is connected.", monitor: "Test", network: "-", target: "-" });
    if (err) throw new HttpError(502, err);
    return NextResponse.json({ ok: true });
  });
