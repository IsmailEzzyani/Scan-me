// AI provider: Anthropic Claude (server-side, streaming, tool use, prompt caching) + Mock. (spec section 3, 12)

import type { AiToolName } from "@/lib/domain/types";

export interface AiMessage {
  role: "user" | "assistant";
  content: string;
}
export interface AiToolCall {
  id: string;
  name: AiToolName | string;
  input: Record<string, unknown>;
}
export interface AiTurnResult {
  text: string;
  toolCalls: AiToolCall[];
  /** input/output token usage for session caps */
  tokensUsed: number;
  stopReason?: string;
}
export interface AiProvider {
  readonly name: string;
  /** one model turn; caller executes tools and re-calls. system is cached when supported. */
  turn(args: { system: string; messages: AiMessage[]; tools: unknown[]; model: string; toolResults?: { id: string; content: string }[] }): Promise<AiTurnResult>;
}

// ---------- Mock AI (works with no Anthropic credentials; classic menu always works) ----------
export class MockAiProvider implements AiProvider {
  readonly name = "mock";
  async turn(args: { system: string; messages: AiMessage[] }): Promise<AiTurnResult> {
    const last = args.messages[args.messages.length - 1]?.content ?? "";
    // Deterministic, harmless reply. Never invents dishes; points to menu/tools.
    return {
      text: `(mock AI) I can help you explore the menu. You said: "${last.slice(0, 120)}". Tell me what you're in the mood for, or I can add items to your cart.`,
      toolCalls: [],
      tokensUsed: Math.ceil((args.system.length + last.length) / 4),
      stopReason: "end_turn",
    };
  }
}

// ---------- Anthropic Claude ----------
export class AnthropicAiProvider implements AiProvider {
  readonly name = "anthropic";
  constructor(private readonly apiKey: string) {}

  async turn(args: { system: string; messages: AiMessage[]; tools: unknown[]; model: string; toolResults?: { id: string; content: string }[] }): Promise<AiTurnResult> {
    // Lazy import so mock works without the SDK at runtime in dev.
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic({ apiKey: this.apiKey });

    // Build message list; inject tool results as tool_result blocks on a trailing user message.
    const messages: Array<{ role: "user" | "assistant"; content: unknown }> = args.messages.map((m) => ({ role: m.role, content: m.content }));
    if (args.toolResults && args.toolResults.length > 0) {
      messages.push({ role: "user", content: args.toolResults.map((tr) => ({ type: "tool_result", tool_use_id: tr.id, content: tr.content })) });
    }

    const res = await client.messages.create({
      model: args.model,
      max_tokens: 1024,
      // Prompt caching for the (stable) menu in the system prompt. (spec 3)
      system: [{ type: "text", text: args.system, cache_control: { type: "ephemeral" } }],
      tools: args.tools as never,
      messages: messages as never,
    });

    let text = "";
    const toolCalls: AiToolCall[] = [];
    for (const block of res.content) {
      if (block.type === "text") text += block.text;
      else if (block.type === "tool_use") toolCalls.push({ id: block.id, name: block.name, input: (block.input ?? {}) as Record<string, unknown> });
    }
    const usage = res.usage;
    const tokensUsed = (usage?.input_tokens ?? 0) + (usage?.output_tokens ?? 0);
    return { text, toolCalls, tokensUsed, stopReason: res.stop_reason ?? undefined };
  }
}
