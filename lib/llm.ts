// One place that talks to Claude. Every call returns structured JSON
// (validated against a schema by the API) and is logged with tokens, cost and time.
import Anthropic from "@anthropic-ai/sdk";
import { costOf, type ModelId } from "./config";
import { logStep } from "./db";
import { isMock, mockReply } from "./mock";

let client: Anthropic | null = null;
function getClient() {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set. Add it to .env.local.");
  client ??= new Anthropic({ maxRetries: 2, timeout: 120_000 });
  return client;
}

export interface CallResult<T> {
  data: T;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  ms: number;
}

export async function callStructured<T>(opts: {
  runId: string;
  step: string;
  model: ModelId;
  system: string;
  user: string;
  schema: Record<string, unknown>;
  maxTokens?: number;
  logDetail?: unknown;
  /** "off" skips Claude's hidden reasoning before answering: much faster for simple steps. */
  thinking?: "off" | "default";
}): Promise<CallResult<T>> {
  const t0 = Date.now();
  if (isMock()) {
    const data = mockReply(opts.step, opts.user) as T;
    logStep(opts.runId, opts.step, { model: "mock", ms: Date.now() - t0, detail: { mock: true, ...(opts.logDetail as object) } });
    return { data, inputTokens: 0, outputTokens: 0, costUsd: 0, ms: Date.now() - t0 };
  }
  // Haiku 5.5 thinks by default; "disabled" turns it off (at effort high or below).
  // Sonnet 5.5 doesn't accept "disabled"; "between_tools" makes it answer without thinking first.
  // Source: platform.claude.com/docs/en/build-with-claude/thinking (checked 17 Dec 2026).
  const thinkingOff =
    opts.thinking === "off"
      ? opts.model.startsWith("claude-sonnet")
        ? ({ type: "between_tools" } as const)
        : ({ type: "disabled" } as const)
      : undefined;
  const base = {
    model: opts.model,
    max_tokens: opts.maxTokens ?? 4000,
    system: opts.system,
    messages: [{ role: "user" as const, content: opts.user }],
    output_config: { format: { type: "json_schema" as const, schema: opts.schema } },
  };
  let thinkingUsed = thinkingOff ? thinkingOff.type : "default";
  let res: Anthropic.Message;
  try {
    res = await getClient().messages.create(thinkingOff ? { ...base, thinking: thinkingOff } : base);
  } catch (err) {
    // If a model rejects the setting, fall back to the default rather than fail the path.
    if (thinkingOff && err instanceof Anthropic.BadRequestError && /thinking/i.test(err.message)) {
      thinkingUsed = "default (fallback: " + err.message.slice(0, 80) + ")";
      res = await getClient().messages.create(base);
    } else throw err;
  }
  const ms = Date.now() - t0;
  const text = res.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  const inputTokens = res.usage.input_tokens + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0);
  const outputTokens = res.usage.output_tokens;
  const costUsd = costOf(opts.model, inputTokens, outputTokens);
  // When output is cut off, keep the start and end of what was written so the failure can be diagnosed.
  const cutOff = res.stop_reason === "max_tokens" ? { partial_start: text.slice(0, 3000), partial_end: text.slice(-1500), chars: text.length } : {};
  logStep(opts.runId, opts.step, {
    model: opts.model,
    inputTokens,
    outputTokens,
    costUsd,
    ms,
    detail: {
      stop_reason: res.stop_reason,
      // Which kinds of content came back (e.g. text, thinking): explains output tokens beyond the visible text.
      blocks: res.content.map((b) => b.type).join(","),
      thinking: thinkingUsed,
      text_chars: text.length,
      ...cutOff,
      ...(opts.logDetail as object),
    },
  });
  if (res.stop_reason === "max_tokens") throw new Error(`Claude ran out of output tokens during "${opts.step}".`);
  let data: T;
  try {
    data = JSON.parse(text) as T;
  } catch {
    throw new Error(`Claude returned invalid JSON during "${opts.step}".`);
  }
  return { data, inputTokens, outputTokens, costUsd, ms };
}
