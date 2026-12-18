// Test mode (HUGINN_MOCK=1): fake search results and fake model replies, so the
// whole app, the MCP server and the eval runner can be tested without API keys or
// spending money. Paths built in test mode are clearly labeled as test data.
import type { ExaResult } from "./exa";

export const isMock = () => process.env.HUGINN_MOCK === "1";

const FIXTURES: ExaResult[] = [
  {
    url: "https://www.anthropic.com/news/claude-fable-5-2",
    title: "Introducing Claude Fable 5.2 (test data)",
    publishedDate: "2026-11-09T17:00:00Z",
    text:
      "Today we are releasing Claude Fable 5.2, our most capable model for coding, finance and the sciences.\n\n" +
      "Claude Fable 5.2 is available on paid Claude plans and on the Claude API as claude-fable-5-2. Pricing is $8 per million input tokens and $40 per million output tokens.\n\n" +
      "Claude Mythos 5.2 is the same model with fewer safeguards. It is available only to vetted organizations through our verification programs.\n\n" +
      "In our own tests, Fable 5.2 scores 49.1% on FrontierCode 2.0, up from 32.4% for Fable 5.1. For most coding and knowledge work, we recommend starting with Claude Opus 5.5.",
  },
  {
    url: "https://platform.claude.com/docs/en/about-claude/pricing",
    title: "Pricing - Claude Platform Docs (test data)",
    publishedDate: "2026-11-20T00:00:00Z",
    text:
      "Claude Opus 5.5 costs $4 per million input tokens and $20 per million output tokens.\n\n" +
      "Claude Haiku 5.5 costs $0.10 per million input tokens and $0.50 per million output tokens for prompts up to 100k tokens. The Batch API gives a 50% discount.",
  },
  {
    url: "https://openai.com/index/introducing-gpt-6-2-astra-sol",
    title: "Introducing GPT-6.2 Astra and Sol (test data)",
    publishedDate: "2026-11-17T17:00:00Z",
    text:
      "Today we're launching GPT-6.2 Astra, our frontier model for the hardest projects, and GPT-6.2 Sol for everyday work.\n\n" +
      "GPT-6.2 Astra is priced at $8 per million input tokens and $40 per million output tokens. GPT-6.2 Sol costs $2 and $10.\n\n" +
      "On FrontierCode 2.0, Astra scores 44.2% and Sol scores 43.8% in our evaluations.",
  },
  {
    url: "https://artificialanalysis.ai/models/claude-fable-5-2",
    title: "Claude Fable 5.2 - Intelligence Index (test data)",
    publishedDate: "2026-11-18T00:00:00Z",
    text: "On the Artificial Analysis Intelligence Index, Claude Fable 5.2 scores 65, GPT-6.2 Astra scores 62 and GPT-6.2 Sol scores 57. These are independent evaluations run by Artificial Analysis.",
  },
  {
    url: "https://techcrunch.com/2026/11/09/anthropic-fable-5-2",
    title: "Anthropic launches Fable 5.2 (test data)",
    publishedDate: "2026-11-09T18:00:00Z",
    text: "Anthropic released Claude Fable 5.2 on Monday, its third Fable model in five months, alongside Mythos 5.2. The company says output is up to 30% faster than Fable 5.1.",
  },
  {
    url: "https://digg.com/ai/fable-thread",
    title: "Fable thread (test data, untrusted site)",
    publishedDate: "2026-11-10T00:00:00Z",
    text: "Random forum discussion about Fable with unverified claims that it costs $3.",
  },
];

export function mockSearch(opts: { query: string; includeDomains?: string[]; text?: boolean; numResults?: number }) {
  const inc = opts.includeDomains;
  const results = FIXTURES.filter((r) => {
    if (!inc) return true;
    const u = new URL(r.url);
    const hp = u.hostname.replace(/^www\./, "") + u.pathname;
    return inc.some((d) => (d.includes("/") ? hp.startsWith(d) : hp.split("/")[0] === d || hp.split("/")[0].endsWith("." + d)));
  })
    .slice(0, opts.numResults ?? 5)
    .map((r) => ({ ...r, text: opts.text === false ? undefined : r.text, highlights: [r.text!.slice(0, 200)] }));
  return { results, costUsd: 0 };
}

/** Fake structured replies, built from the prompt so citations point at real passage IDs. */
export function mockReply(step: string, user: string): unknown {
  const passages = [...user.matchAll(/\[(P\d+)\][^\n]*\n([^\n]+)/g)].map((m) => ({ id: m[1], text: m[2] }));
  const firstSentence = (t: string) => (t.match(/[^.!?]+[.!?]/)?.[0] ?? t).trim();
  if (step === "plan")
    return {
      topic: "Claude Fable 5.2",
      is_recent_news: true,
      focus: "Claude Fable 5.2 and how it compares on price",
      skipped: ["Mythos 5.2 access programs"],
      sub_questions: [
        { question: "What did Anthropic release?", search_query: "Claude Fable 5.2 release" },
        { question: "How does it compare with Opus 5.5 and GPT-6.2?", search_query: "Fable 5.2 vs GPT-6.2 Astra pricing benchmarks" },
        { question: "What is still unclear?", search_query: "Fable 5.2 independent benchmark" },
      ],
    };
  if (step === "write") {
    const pts = passages.slice(0, 8);
    const p = (i: number) => pts[i % pts.length];
    return {
      status: "ok",
      title: "[Test data] Claude Fable 5.2 in context",
      key_facts: [
        { fact: firstSentence(p(0).text), passage_ids: [p(0).id] },
        { fact: "It costs $123 per million tokens (DROPPED to test the key-facts check).", passage_ids: [p(1).id] },
      ],
      cards: [
        { kind: "what_happened", heading: "What happened", lede: firstSentence(p(0).text), lede_passage_ids: [p(0).id],
          points: [{ text: firstSentence(p(1).text), passage_ids: [p(1).id], synthesis: false },
                   { text: "It scored 88.8% on every benchmark (INVENTED to test the checks).", passage_ids: [p(0).id], synthesis: false }],
          suggested_questions: ["How much does it cost?"], disagreement: false },
        { kind: "comparison", heading: "How it compares", lede: firstSentence(p(2).text), lede_passage_ids: [p(2).id],
          points: [{ text: firstSentence(p(3).text), passage_ids: [p(3).id], synthesis: false },
                   { text: "This claim cites a passage that does not exist.", passage_ids: ["P99"], synthesis: false }],
          suggested_questions: ["Why aren't the scores comparable?"], disagreement: true },
        { kind: "why_it_matters", heading: "Why it matters", lede: firstSentence(p(4).text), lede_passage_ids: [p(4).id],
          points: [{ text: "Choose models by task and cost per task, not by which is newest.", passage_ids: [p(4).id], synthesis: true }],
          suggested_questions: ["What should my team test?"], disagreement: false },
        { kind: "still_unclear", heading: "Still unclear", lede: firstSentence(p(5).text), lede_passage_ids: [p(5).id],
          points: [], suggested_questions: [], disagreement: false },
      ],
      conflicts: [{ topic: "Coding benchmark scores", claims: [{ text: "Anthropic reports one score", passage_ids: [p(0).id] }, { text: "OpenAI reports another", passage_ids: [p(2).id] }], handling: "show_both" }],
      recap: ["Test recap one.", "Test recap two.", "Test recap three."],
    };
  }
  if (step === "verify") {
    const ids = [...user.matchAll(/### (C\d+-[LP]\d*)[^\n]*\nClaim: ([^\n]+)/g)];
    return { verdicts: ids.map((m) => ({ claim_id: m[1], verdict: /INVENTED/.test(m[2]) ? "unsupported" : "supported", reason: "test verdict" })) };
  }
  if (step === "answer") return { can_answer: passages.length > 0, points: passages.slice(0, 1).map((p) => ({ text: firstSentence(p.text), passage_ids: [p.id], synthesis: false })) };
  if (step === "label") {
    const ids = [...user.matchAll(/^(T\d+) \| ([^|]+) \| [^|]+ \| ([^\n]+)/gm)];
    return { items: ids.map((m) => ({ id: m[1], keep: true, kind: "Models", importance: 2, title: m[3].replace(" (test data)", ""), question: `What is ${m[3].replace(" (test data)", "")}?` })) };
  }
  if (step === "judge_coverage") {
    const kps = [...user.matchAll(/^(\d+)\. (.+)$/gm)];
    const rules = [...user.matchAll(/^R(\d+): /gm)];
    return { clarity: 4, unexplained_terms: ["FrontierCode"], results: kps.map((m) => ({ index: Number(m[1]), covered: Number(m[1]) % 2 === 0, evidence: "test" })), made_up: rules.slice(0, 1).map((r) => ({ rule: "R" + r[1], evidence: "test" })) };
  }
  throw new Error("No mock reply for step " + step);
}
