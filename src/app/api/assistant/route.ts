import { NextRequest, NextResponse } from "next/server";
import { withMetered } from "@/server/http";
import { AI_INPUT_LIMITS, aiCostUsd } from "@/server/plans";
import {
  ASSISTANT_SYSTEM_PROMPT,
  ASSISTANT_TOOL,
  getAnthropicClient,
  ASSISTANT_MODEL,
} from "@/lib/anthropic";
import type { AssistantRequest, AssistantResponse, CanvasOp } from "@/types/flow";

export const POST = (req: NextRequest) =>
  withMetered(req, "assistant", async ({ meta }) => {
  try {
    const body = (await req.json()) as AssistantRequest;

    if (!body?.messages?.length) {
      return NextResponse.json(
        { error: "Missing required field: messages" },
        { status: 400 }
      );
    }

    const L = AI_INPUT_LIMITS;
    if (body.messages.length > L.assistantMessages || body.messages.some((m) => typeof m.content !== "string" || m.content.length > L.assistantMessageChars)) {
      return NextResponse.json({ error: "This conversation is too long. Start a new chat and try again." }, { status: 413 });
    }
    const graphJson = JSON.stringify(body.graph, null, 2) ?? "";
    if (graphJson.length > L.assistantGraphChars) {
      return NextResponse.json({ error: "The canvas is too large for the assistant to read. Try with a smaller flow." }, { status: 413 });
    }

    const anthropic = getAnthropicClient();

    const graphContext = `Current canvas graph:\n${graphJson}`;

    const message = await anthropic.messages.create({
      model: ASSISTANT_MODEL,
      max_tokens: 4000,
      // The fixed instructions come first and are marked cacheable; the canvas changes every call, so it goes after them.
      system: [
        { type: "text", text: ASSISTANT_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
        { type: "text", text: graphContext },
      ],
      tools: [ASSISTANT_TOOL],
      tool_choice: { type: "auto" },
      messages: body.messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    });

    const u = message.usage;
    meta.model = ASSISTANT_MODEL;
    meta.inTok = u.input_tokens;
    meta.outTok = u.output_tokens;
    meta.cacheRead = u.cache_read_input_tokens ?? 0;
    meta.cacheWrite = u.cache_creation_input_tokens ?? 0;
    meta.usd = aiCostUsd(ASSISTANT_MODEL, { input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 });

    let reply = "";
    const ops: CanvasOp[] = [];

    for (const block of message.content) {
      if (block.type === "text") {
        reply += block.text;
      } else if (
        block.type === "tool_use" &&
        block.name === "propose_canvas_changes"
      ) {
        const input = block.input as { ops?: CanvasOp[] };
        if (Array.isArray(input.ops)) ops.push(...input.ops);
      }
    }

    if (!reply.trim()) {
      reply = ops.length
        ? "Done — check the canvas."
        : "I didn't have anything to add. Could you say more about what you'd like?";
    }

    const response: AssistantResponse = { reply, ops };
    return NextResponse.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
});
