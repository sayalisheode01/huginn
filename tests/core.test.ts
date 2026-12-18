import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, tier1Domains, classifyOpen } from "../lib/sources";
import { significantNumbers, checkClaim, checkCards } from "../lib/checks";
import { splitIntoPassages, selectPassages, topPassagesFor } from "../lib/passages";
import type { Card, Passage, Source } from "../lib/types";

test("classify: primary, coverage, path prefix, unknown", () => {
  assert.equal(classify("https://www.anthropic.com/news/x")?.tier, 1);
  assert.equal(classify("https://platform.claude.com/docs/en/x")?.label, "Anthropic docs");
  assert.equal(classify("https://techcrunch.com/2026/11/x")?.tier, 2);
  assert.equal(classify("https://huggingface.co/blog/qwen")?.tier, 1);
  assert.equal(classify("https://huggingface.co/models"), null);
  assert.equal(classify("https://digg.com/ai/x"), null);
  assert.equal(classify("https://example.org/a", ["example.org"])?.tier, 2);
  assert.equal(classifyOpen("https://digg.com/ai/x"), null); // blocked
  assert.equal(classifyOpen("https://old.reddit.com/r/x"), null); // blocked subdomain
  assert.equal(classifyOpen("https://ollama.com/blog/x")?.tier, 3); // open web
  assert.equal(classifyOpen("https://ollama.com/blog/x", [], ["ollama.com"]), null); // rejected in review
  assert.equal(classifyOpen("https://www.anthropic.com/news/x")?.tier, 1);
  assert.ok(tier1Domains("Anthropic").includes("anthropic.com"));
});

test("significantNumbers keeps decimals, money, percents, big numbers", () => {
  assert.deepEqual(significantNumbers("costs $8 and 49.1% on 3 tests in 2026").sort(), ["2026", "49.1", "8"].sort());
  assert.deepEqual(significantNumbers("three tiers and 2 models"), []);
  assert.deepEqual(significantNumbers("1,000,000 calls"), ["1000000"]);
});

const passages = new Map<string, Passage>([
  ["P1", { id: "P1", sourceId: "S1", text: "Fable 5.2 costs $8 per million input tokens and scored 49.1% on FrontierCode." }],
]);

test("checkClaim: supported numbers pass, invented numbers flagged", () => {
  assert.deepEqual(checkClaim("It costs $8 per million input tokens.", ["P1"], false, passages).issues, []);
  assert.deepEqual(checkClaim("It scored 52.3%.", ["P1"], false, passages).issues, ["number_not_in_source"]);
  assert.deepEqual(checkClaim("Faster model.", [], false, passages).issues, ["no_citation"]);
  const r = checkClaim("Faster.", ["P9", "P1"], false, passages);
  assert.deepEqual(r.ids, ["P1"]);
  assert.deepEqual(r.issues, ["unknown_passage"]);
});

test("checkCards: synthesis only allowed on why_it_matters", () => {
  const cards: Card[] = [
    { kind: "what_happened", heading: "h", lede: "Costs $8.", lede_passage_ids: ["P1"], points: [{ text: "Big deal.", passage_ids: [], synthesis: true }], suggested_questions: [] },
    { kind: "why_it_matters", heading: "h", lede: "Costs $8.", lede_passage_ids: ["P1"], points: [{ text: "Pick by task.", passage_ids: [], synthesis: true }], suggested_questions: [] },
  ];
  const s = checkCards(cards, [...passages.values()]);
  assert.equal(s.claims, 4);
  assert.deepEqual(cards[0].points[0].issues, ["no_citation"]);
  assert.deepEqual(cards[1].points[0].issues, []);
});

test("passages: split, rank primary first, follow-up retrieval", () => {
  const long = Array.from({ length: 20 }, (_, i) => `Paragraph ${i} about Claude Fable pricing and benchmarks in detail.`).join("\n\n");
  const parts = splitIntoPassages(long, 300);
  assert.ok(parts.length > 2 && parts.every((p) => p.length <= 300));
  const sources: Source[] = [
    { id: "S1", url: "https://anthropic.com/a", title: "a", label: "Anthropic", tier: 1 },
    { id: "S2", url: "https://techcrunch.com/b", title: "b", label: "TechCrunch", tier: 2 },
  ];
  const raw = [
    { sourceId: "S2", text: "Fable pricing pricing pricing explained by press." },
    { sourceId: "S1", text: "Fable pricing is $8 per million input tokens." },
    { sourceId: "S2", text: "Unrelated weather report." },
  ];
  const sel = selectPassages(sources, raw, ["Fable pricing"], 1, 10);
  assert.ok(sel.some((p) => p.sourceId === "S1"), "primary source guaranteed");
  assert.ok(!sel.some((p) => p.text.includes("weather")));
  const top = topPassagesFor(sel, "how much does it cost pricing", 1);
  assert.equal(top.length, 1);
});

test("hard-fact checks match exact facts and nothing looser", async () => {
  const { hardFacts } = await import("../evals/hardFacts");
  const q = { must_contain: [["$8"], ["$40"], ["December 11", "11 December"], ["token"]], must_not_match: ["\\b\\d+\\s*(trillion|billion)\\s+parameters"] };
  const good = hardFacts("Released 11 December at $8 / $40.00 per million tokens.", q);
  assert.equal(good.hit, 4);
  const bad = hardFacts("Costs $80 or $8.50, $400 in December 110. About 5 trillion parameters.", q);
  assert.equal(bad.hit, 0);
  assert.equal(bad.forbidden.length, 1);
});

test("key-facts check flags numbers the writer listed but dropped", async () => {
  const { keyFactsCheck } = await import("../lib/pipeline");
  const card = { kind: "what_happened", heading: "h", lede: "Released 11 December at $8 per million.", lede_passage_ids: ["P1"], points: [], suggested_questions: [], disagreement: false };
  const r = keyFactsCheck({ key_facts: [{ fact: "Costs $8 input and $40 output", passage_ids: ["P1"] }], cards: [card as never] });
  assert.equal(r.droppedNumbers, 1);
  assert.deepEqual(r.facts[0].missingNumbers, ["40"]);
});

test("fact boost favours passages with prices, percentages and dates", async () => {
  const { factBoost } = await import("../lib/passages");
  assert.equal(factBoost("It costs $8 per million tokens."), 1.25);
  assert.equal(factBoost("Released on 11 December 2026."), 1.25);
  assert.equal(factBoost("Released on Dec 11."), 1.25);
  assert.equal(factBoost("A 40% drop."), 1.25);
  assert.equal(factBoost("The model is better at coding."), 1);
});
