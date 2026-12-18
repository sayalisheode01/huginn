// Central settings. Everything that affects cost, quality or limits lives here,
// so a change shows up in one diff and evals can override it.

export type ModelId = "claude-haiku-5-5" | "claude-sonnet-5-5";

// USD per million tokens, from Anthropic's pricing page (checked 2 Dec 2026).
// Haiku 5.5 has a higher tier for prompts over 100k tokens.
export const PRICES: Record<ModelId, { in: number; out: number; inLong?: number; outLong?: number }> = {
  "claude-haiku-5-5": { in: 0.1, out: 0.5, inLong: 0.5, outLong: 2.5 },
  "claude-sonnet-5-5": { in: 2, out: 10 },
};

export const MODEL_ALIASES: Record<string, ModelId> = {
  haiku: "claude-haiku-5-5",
  sonnet: "claude-sonnet-5-5",
};

function envModel(name: string, fallback: ModelId): ModelId {
  const v = process.env[name];
  if (!v) return fallback;
  return (MODEL_ALIASES[v] ?? v) as ModelId;
}

export const config = {
  // Which model does which job. Evals compare writer models.
  plannerModel: () => envModel("HUGINN_PLANNER_MODEL", "claude-haiku-5-5"),
  writerModel: () => envModel("HUGINN_WRITER_MODEL", "claude-haiku-5-5"),
  verifierModel: () => envModel("HUGINN_VERIFIER_MODEL", "claude-haiku-5-5"),
  followupModel: () => envModel("HUGINN_FOLLOWUP_MODEL", "claude-haiku-5-5"),
  labelModel: () => envModel("HUGINN_LABEL_MODEL", "claude-haiku-5-5"),

  // Retrieval
  searchDays: Number(process.env.HUGINN_SEARCH_DAYS ?? 365),
  resultsPerQuery: 8,
  maxCharsPerPage: 12000,
  passageChars: 700,
  passagesPerSubQuestion: 8,
  maxPassages: 48,
  // Points per card (besides the lede). 3 since 18 Dec: evals showed 2 dropped key facts
  // (hard facts 8/15 -> 12/15 on 5 news/explainer questions) with no loss in clarity.
  pointsPerCard: Math.min(4, Math.max(1, Number(process.env.HUGINN_POINTS_PER_CARD ?? 3))),

  // Hidden reasoning ("thinking") for planning and writing a path. On since 18 Dec: with it off,
  // Haiku dropped facts (39% vs 61% key points) and fewer claims were backed (70% vs 75-87%).
  // Set HUGINN_STEP_THINKING=off for the old fast mode (~17s instead of ~45s).
  pathThinking: (process.env.HUGINN_STEP_THINKING ?? "on") !== "off",
  // Follow-up answers and topic labels stay fast (no thinking).
  fastSteps: true,

  // Verification pass on/off (evals measure whether it's worth the cost)
  verify: (process.env.HUGINN_VERIFY ?? "on") !== "off",

  // Guardrails
  perVisitorDailyPaths: Number(process.env.HUGINN_PER_VISITOR_DAILY ?? 5),
  globalDailyPaths: Number(process.env.HUGINN_GLOBAL_DAILY ?? 100),
  cacheHours: Number(process.env.HUGINN_CACHE_HOURS ?? 24),

  dbPath: process.env.HUGINN_DB_PATH ?? "data/huginn.db",
};

export function hasAnthropicKey() {
  return process.env.HUGINN_MOCK === "1" || Boolean(process.env.ANTHROPIC_API_KEY);
}
export function hasExaKey() {
  return process.env.HUGINN_MOCK === "1" || Boolean(process.env.EXA_API_KEY);
}

export function costOf(model: ModelId, inputTokens: number, outputTokens: number) {
  const p = PRICES[model];
  if (!p) return 0;
  const long = inputTokens > 100_000 && p.inLong !== undefined;
  const inRate = long ? p.inLong! : p.in;
  const outRate = long ? p.outLong! : p.out;
  return (inputTokens * inRate + outputTokens * outRate) / 1_000_000;
}
