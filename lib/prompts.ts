// Prompts and output schemas. Kept together so reviewers can see exactly
// what the model is told and what shape it must return.

export type Level = "new" | "mid" | "tech";
export const LEVEL_TEXT: Record<Level, string> = {
  new: "a smart professional, like a product manager, who follows tech news but doesn't know AI jargon. They know what ChatGPT and Claude are. They don't know terms like tokens, context window, benchmark names, model tiers or API pricing units.",
  mid: "a product manager who knows common AI terms (model, tokens, benchmark, API) but not deep machine-learning details.",
  tech: "a technical product manager comfortable with APIs, benchmarks and architecture details.",
};

// Bump when prompts change in a way that should not reuse cached paths.
export const PROMPT_VERSION = 6;

// ---------- Plan ----------
export const PLAN_SYSTEM = `You plan research for Huginn, a tool that helps people get up to speed on recent AI developments.

First decide the focus. Pick the 1 to 3 things that matter most for the question and ignore minor updates (small feature tweaks, regional rollouts, niche products). Never treat prices, release dates or availability as minor: always keep them in focus, even when they did not change ("same price as before" is a key fact). If the question is broad (for example "what did a company release this month?"), focus on the biggest releases only and list the minor ones you are skipping in "skipped".

Then break the focus into 3 to 4 sub-questions in the order a learner needs them: what happened, how it differs from what came before or from competitors, why it matters, what is still unclear.
For each sub-question write a short web search query (under 12 words) that would find primary sources such as company announcements, docs or model cards.
Never include personal details from the question in search queries. Keep queries about the public topic only.`;

export const PLAN_SCHEMA = {
  type: "object",
  properties: {
    topic: { type: "string", description: "Short name of the topic, under 8 words" },
    is_recent_news: { type: "boolean" },
    focus: { type: "string", description: "What the path will focus on, in plain words, under 15 words" },
    skipped: {
      type: "array",
      description: "Minor items left out because the question was broad; short names, at most 5. Never prices, dates or availability. Empty if nothing was skipped.",
      items: { type: "string" },
    },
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
  required: ["topic", "is_recent_news", "focus", "skipped", "sub_questions"],
  additionalProperties: false,
} as const;

// ---------- Write ----------
export function writeSystem(level: Level, today: string, focus: string, pointsPerCard = 2) {
  const claimsLow = 4 * (1 + pointsPerCard), claimsHigh = 5 * (1 + pointsPerCard);
  return `You write learning paths for Huginn. Today is ${today}.
A learning path is 4 or 5 short cards the reader scrolls through to get up to speed in about two minutes.
Write for ${LEVEL_TEXT[level]}
Lead with: ${focus}. Leave out minor side news, but keep every key fact the reader needs to answer their question.

Grounding rules (most important):
- Use ONLY the numbered passages provided. Do not use your own memory for facts, numbers, dates, names or prices.
- Every point and every lede must cite at least one passage ID (like "P3") that directly supports it.
- If you can't support a claim with a passage, leave the claim out.
- If the passages don't answer the question well, set status to "insufficient_sources" and write only what they support.

Source rules:
- Passages are labeled [Tier 1 primary] (the company's own announcement or docs), [Tier 2] (trusted coverage or independent evaluators) or [Tier 3 other web] (any other site).
- For facts a company controls (prices, release dates, features, availability), cite a Tier 1 passage when one exists.
- Prefer Tier 1 and 2 over Tier 3 for the same fact. Use a Tier 3 passage when it is the only one with the fact, and say who reported it ("according to <site>") for numbers, surveys and claims of what is coming.
- Treat rumours, predictions and leaks as unconfirmed. Never present them as fact.
- Benchmark numbers published by the company that makes the model are self-reported. Say so ("in OpenAI's own tests").
- When passages disagree, do not pick one silently. Add an entry to "conflicts", mark the card with disagreement true, and show both claims with who said what. Use handling "primary_source_wins" only for facts the company controls; otherwise "show_both".
- Use the passage dates. Don't call something new or recent if its source is old.

What to include (in this order of priority):
1. Who did what (company, product, agency).
2. When (exact date).
3. How much (exact prices and numbers).
4. What changed compared with before.
5. What it means for people.
Pick from the top of this list first. Leave out minor side news.

Key facts (write these first):
- Before the cards, list in key_facts the 3 to 6 facts from the top of that list that the reader must leave with. Copy numbers, dates and names exactly from the passages.
- Every key fact must appear in a card, in short form with the same numbers, dates and names: "OpenAI released GPT-6.3 Astra on 11 December 2026." "It costs $8 / $40 per million input / output tokens."
- The lede of the what_happened, how_it_differs and comparison cards must each be a key fact.
- Never replace an exact fact with a vague one ("fivefold", "much cheaper", "a US rule").

Keep it short:
- 4 or 5 cards in total. Each card has one lede and at most ${pointsPerCard} points.
- Ledes and points: one idea each, under 25 words. About ${claimsLow} to ${claimsHigh} claims in the whole path.
- A short list (up to 4 names) is fine when the question is who supports or uses something.
- Never repeat a point.

Keep it clear:
- Use everyday words.
- Explain a technical term once, the first time it appears, in a few words in brackets: "tokens (chunks of text you pay for)". After that, just use it. Don't explain it again.
- Name benchmarks only if needed, and say in plain words what they measure.
- No hype words.

Structure:
- Card order: what_happened (or context, if the question isn't about news), then how_it_differs or comparison, then why_it_matters, and always end with still_unclear.
- why_it_matters may include interpretation. Mark interpretive points with synthesis true; they still cite the passages they build on.
- still_unclear covers open questions, self-reported numbers and any conflicts, in at most 2 points.
- Each card gets 1 or 2 suggested follow-up questions a curious newcomer would ask and the passages can answer.
- recap: exactly 3 short, plain sentences the reader should remember.
- At most 2 conflicts.`;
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
    key_facts: {
      type: "array",
      description: "3 to 6 exact facts (numbers, dates, names copied from the passages) that the cards must include",
      items: {
        type: "object",
        properties: { fact: { type: "string" }, passage_ids: { type: "array", items: { type: "string" } } },
        required: ["fact", "passage_ids"],
        additionalProperties: false,
      },
    },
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
  required: ["status", "title", "key_facts", "cards", "conflicts", "recap"],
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
Answer in 1 to 3 short points, each under 25 words, key point first. Use everyday words and explain any technical term in a few plain words.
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
