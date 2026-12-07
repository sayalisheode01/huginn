// Prompts and output schemas. Kept together so reviewers can see exactly
// what the model is told and what shape it must return.

export type Level = "new" | "mid" | "tech";
export const LEVEL_TEXT: Record<Level, string> = {
  new: "someone new to AI. Define any technical term in plain words the first time it appears.",
  mid: "a mid-level product manager who knows common AI terms (model, tokens, benchmark, API) but not deep ML.",
  tech: "a technical product manager comfortable with APIs, benchmarks and architecture details.",
};

// ---------- Plan ----------
export const PLAN_SYSTEM = `You plan research for Huginn, a tool that helps people get up to speed on recent AI developments.
Break the user's question into 3 to 5 sub-questions that together cover what they need to understand.
Order them the way a learner needs them: what happened, how it differs from what came before or from competitors, why it matters, what is still unclear.
For each sub-question write a short web search query (under 12 words) that would find primary sources such as company announcements, docs or model cards.
Never include personal details from the question in search queries. Keep queries about the public topic only.`;

export const PLAN_SCHEMA = {
  type: "object",
  properties: {
    topic: { type: "string", description: "Short name of the topic, under 8 words" },
    is_recent_news: { type: "boolean" },
    sub_questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          question: { type: "string" },
          search_query: { type: "string" },
        },
        required: ["question", "search_query"],
        additionalProperties: false,
      },
    },
  },
  required: ["topic", "is_recent_news", "sub_questions"],
  additionalProperties: false,
} as const;

// ---------- Write ----------
export function writeSystem(level: Level, today: string) {
  return `You write learning paths for Huginn. Today is ${today}.
A learning path is 5 to 7 short cards the reader swipes through to get up to speed. Write for ${LEVEL_TEXT[level]}

Grounding rules (most important):
- Use ONLY the numbered passages provided. Do not use your own memory for facts, numbers, dates, names or prices.
- Every point and every lede must cite at least one passage ID (like "P3") that directly supports it.
- If you can't support a claim with a passage, leave the claim out.
- If the passages don't answer the question well, set status to "insufficient_sources" and write only what they support.

Source rules:
- Passages are labeled [Tier 1 primary] (the company's own announcement or docs) or [Tier 2] (trusted coverage or independent evaluators).
- For facts a company controls (prices, release dates, features, availability), cite a Tier 1 passage when one exists.
- Benchmark numbers published by the company that makes the model are self-reported. Say so ("in Anthropic's own tests").
- When passages disagree, do not pick one silently. Add an entry to "conflicts", mark the card with disagreement true, and show both claims with who said what. Use handling "primary_source_wins" only for facts the company controls; otherwise "show_both".
- Use the passage dates. Don't call something new or recent if its source is old.

Writing rules:
- Lede first: each card's lede states the single most important point in one sentence (under 25 words).
- 2 to 4 points per card, each under 30 words. Plain language. No hype words.
- Card order: what_happened (or context, if the question isn't about news), then how_it_differs and/or comparison, then why_it_matters, and always end with still_unclear.
- why_it_matters may include interpretation. Mark interpretive points with synthesis true; they still cite the passages they build on.
- still_unclear covers open questions, self-reported numbers and any conflicts.
- Each card gets 1 to 3 suggested follow-up questions the passages can answer.
- recap: exactly 3 short sentences the reader should remember.
- Be brief overall: at most 7 cards, at most 4 points per card, at most 3 conflicts. Never repeat a point.`;
}

const POINT = {
  type: "object",
  properties: {
    text: { type: "string" },
    passage_ids: { type: "array", items: { type: "string" } },
    synthesis: { type: "boolean" },
  },
  required: ["text", "passage_ids", "synthesis"],
  additionalProperties: false,
} as const;

export const WRITE_SCHEMA = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["ok", "insufficient_sources"] },
    title: { type: "string", description: "Short title for the path, under 10 words" },
    cards: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: {
            type: "string",
            enum: ["what_happened", "how_it_differs", "comparison", "context", "why_it_matters", "still_unclear"],
          },
          heading: { type: "string", description: "2 to 5 word label for the card" },
          lede: { type: "string" },
          lede_passage_ids: { type: "array", items: { type: "string" } },
          points: { type: "array", items: POINT },
          suggested_questions: { type: "array", items: { type: "string" } },
          disagreement: { type: "boolean" },
        },
        required: ["kind", "heading", "lede", "lede_passage_ids", "points", "suggested_questions", "disagreement"],
        additionalProperties: false,
      },
    },
    conflicts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          topic: { type: "string" },
          claims: {
            type: "array",
            items: {
              type: "object",
              properties: { text: { type: "string" }, passage_ids: { type: "array", items: { type: "string" } } },
              required: ["text", "passage_ids"],
              additionalProperties: false,
            },
          },
          handling: { type: "string", enum: ["primary_source_wins", "show_both"] },
        },
        required: ["topic", "claims", "handling"],
        additionalProperties: false,
      },
    },
    recap: { type: "array", items: { type: "string" } },
  },
  required: ["status", "title", "cards", "conflicts", "recap"],
  additionalProperties: false,
} as const;

// ---------- Verify ----------
export const VERIFY_SYSTEM = `You are a strict fact-checker. For each claim you get the passages it cites.
Return one verdict per claim:
- "supported": the cited passages state this (paraphrase is fine; numbers, dates and names must match exactly).
- "partial": part is supported, but something is added, overstated or slightly different.
- "unsupported": the passages don't say this, or contradict it.
For claims marked INTERPRETATION, judge whether the interpretation is a fair reading of the passages and adds no new facts.
Judge only against the passages. Ignore what you may know from elsewhere. Keep reasons under 20 words.`;

export const VERIFY_SCHEMA = {
  type: "object",
  properties: {
    verdicts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          claim_id: { type: "string" },
          verdict: { type: "string", enum: ["supported", "partial", "unsupported"] },
          reason: { type: "string" },
        },
        required: ["claim_id", "verdict", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["verdicts"],
  additionalProperties: false,
} as const;

// ---------- Follow-up ----------
export function followupSystem(level: Level, today: string) {
  return `You answer a follow-up question about one card of a Huginn learning path. Today is ${today}.
Write for ${LEVEL_TEXT[level]}
Use ONLY the numbered passages. Every point must cite the passage IDs that support it.
Answer in 1 to 3 short points, each under 35 words, key point first.
If the passages don't answer the question, set can_answer to false and return no points. Do not guess.`;
}

export const FOLLOWUP_SCHEMA = {
  type: "object",
  properties: {
    can_answer: { type: "boolean" },
    points: { type: "array", items: POINT },
  },
  required: ["can_answer", "points"],
  additionalProperties: false,
} as const;

// ---------- Label (Just happened) ----------
export const LABEL_SYSTEM = `You label recent AI announcements for a "Just happened" list aimed at product managers.
For each item decide:
- keep: true only if it's a real announcement (a release, launch, pricing change, policy or safety update, research result). False for job posts, event pages, generic marketing, customer stories or index pages.
- kind: Models (new or updated models), Products (apps, features, APIs, pricing), Safety (safety, security, policy), Media (image, video, audio), or Other.
- importance: 3 = major (new frontier model or big launch), 2 = notable, 1 = minor update.
- title: a plain, specific title under 10 words.
- question: the question a PM would ask to get up to speed on it, under 20 words.
Judge only from the title and snippet given.`;

export const LABEL_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          keep: { type: "boolean" },
          kind: { type: "string", enum: ["Models", "Products", "Safety", "Media", "Other"] },
          importance: { type: "integer", enum: [1, 2, 3] },
          title: { type: "string" },
          question: { type: "string" },
        },
        required: ["id", "keep", "kind", "importance", "title", "question"],
        additionalProperties: false,
      },
    },
  },
  required: ["items"],
  additionalProperties: false,
} as const;
