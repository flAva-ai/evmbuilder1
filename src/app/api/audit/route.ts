import { NextRequest, NextResponse } from "next/server";
import { withMetered } from "@/server/http";
import { AI_INPUT_LIMITS, aiCostUsd } from "@/server/plans";
import {
  getAnthropicClient,
  AUDIT_SYSTEM_PROMPT,
  AUDIT_MODEL,
  parseJsonResponse,
} from "@/lib/anthropic";
import type { AuditRequest, AuditResponse } from "@/types/flow";

export const POST = (req: NextRequest) =>
  withMetered(req, "audit", async ({ meta }) => {
  try {
    const body = (await req.json()) as AuditRequest;

    if (!body?.code || typeof body.code !== "string") {
      return NextResponse.json(
        { error: "Missing required field: code" },
        { status: 400 }
      );
    }

    if (body.code.length > AI_INPUT_LIMITS.auditChars) {
      return NextResponse.json({ error: `That contract is too long to audit here (limit ${AI_INPUT_LIMITS.auditChars.toLocaleString()} characters). Audit it in parts.` }, { status: 413 });
    }

    const anthropic = getAnthropicClient();

    const message = await anthropic.messages.create({
      model: AUDIT_MODEL,
      max_tokens: 4000,
      system: AUDIT_SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: `Audit the following Solidity contract:\n\n\`\`\`solidity\n${body.code}\n\`\`\``,
        },
      ],
    });

    meta.model = AUDIT_MODEL;
    meta.inTok = message.usage.input_tokens;
    meta.outTok = message.usage.output_tokens;
    meta.usd = aiCostUsd(AUDIT_MODEL, { input: message.usage.input_tokens, output: message.usage.output_tokens });

    const textBlock = message.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") {
      return NextResponse.json(
        { error: "Model returned no text content" },
        { status: 502 }
      );
    }

    const parsed = parseJsonResponse<AuditResponse>(textBlock.text);
    return NextResponse.json(parsed);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
});
