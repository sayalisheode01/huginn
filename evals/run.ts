// Eval runner: builds a path for every golden question with each writer model,
// then scores citation support, key-point coverage, primary-source share, cost and time.
// Optional baseline: one Claude call with Anthropic's built-in web search.
//
//   npm run eval                          # Haiku vs Sonnet, all questions
//   npm run eval -- --models haiku        # one model
//   npm run eval -- --limit 2 --baseline  # quick run plus the baseline
import "../lib/loadEnv";
import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { MODEL_ALIASES, costOf, type ModelId } from "../lib/config";
import { generatePath } from "../lib/pipeline";
import { callStructured } from "../lib/llm";
import { getDb, newId, startRun, finishRun } from "../lib/db";
import type { LearningPath } from "../lib/types";

const argv = process.argv.slice(2);
const flag = (n: string) => argv.includes(n);
const opt = (n: string, d: string) => (argv.indexOf(n) >= 0 ? argv[argv.indexOf(n) + 1] : d);
const models = opt("--models", "haiku,sonnet").split(",").map((m) => MODEL_ALIASES[m.trim()] ?? (m.trim() as ModelId));
const limit = Number(opt("--limit", "99"));
const judgeModel = (MODEL_ALIASES[process.env.HUGINN_JUDGE_MODEL ?? "sonnet"] ?? "claude-sonnet-5-5") as ModelId;

interface Golden { id: string; question: string; key_points: string[]; tests: string[] }
const goldenFile = JSON.parse(fs.readFileSync(path.join(__dirname, "golden.json"), "utf8")) as { version?: string; questions: Golden[] };
const golden = goldenFile.questions.slice(0, limit);

const COVERAGE_SCHEMA = {
  type: "object",
  properties: {
    clarity: { type: "integer", enum: [1, 2, 3, 4, 5], description: "How easy the path is for a smart reader who doesn't know AI jargon: 5 = everything clear, 1 = full of unexplained jargon" },
    unexplained_terms: { type: "array", items: { type: "string" }, description: "Technical terms or product names used without a plain explanation" },
    results: {
      type: "array",
      items: {
        type: "object",
        properties: { index: { type: "integer" }, covered: { type: "boolean" }, evidence: { type: "string" } },
        required: ["index", "covered", "evidence"],
        additionalProperties: false,
      },
    },
  },
  required: ["clarity", "unexplained_terms", "results"],
  additionalProperties: false,
} as const;

async function coverage(runId: string, text: string, keyPoints: string[]) {
  const res = await callStructured<{ clarity: number; unexplained_terms: string[]; results: { index: number; covered: boolean; evidence: string }[] }>({
    runId,
    step: "judge_coverage",
    model: judgeModel,
    system:
      "You grade a learning path. 1) Coverage: a key point is covered only if the path states it accurately (numbers and dates must match); paraphrase is fine; quote the evidence in under 20 words, or say 'missing'. 2) Clarity, for a smart professional who follows tech news but doesn't know AI jargon: score 1 to 5 and list every technical term or product name used without a plain explanation.",
    user: `Key points:\n${keyPoints.map((k, i) => `${i}. ${k}`).join("\n")}\n\nLearning path:\n${text}`,
    schema: COVERAGE_SCHEMA,
    maxTokens: 1500,
  });
  return { covered: res.data.results.filter((r) => r.covered).length, detail: res.data.results, clarity: res.data.clarity, jargon: res.data.unexplained_terms, cost: res.costUsd };
}

function pathText(p: LearningPath) {
  return p.cards
    .map((c) => `## ${c.heading}\n${c.lede}\n${c.points.map((x) => "- " + x.text).join("\n")}`)
    .concat(["Recap: " + p.recap.join(" ")])
    .join("\n\n");
}

function verifyStats(pathId: string) {
  const run = getDb().prepare("select id from runs where path_id = ? and status != 'cached' order by created_at desc limit 1").get(pathId) as { id: string } | undefined;
  if (!run) return { supported: 0, partial: 0, unsupported: 0, claims: [] as { claim_id: string; verdict: string; reason: string }[] };
  const row = getDb().prepare("select detail from steps where run_id = ? and step = 'verify_detail'").get(run.id) as { detail: string } | undefined;
  if (!row) return { supported: 0, partial: 0, unsupported: 0, claims: [] };
  const d = JSON.parse(row.detail) as { verdicts: { claim_id: string; verdict: string; reason: string }[]; precheckFailed: string[] };
  return {
    supported: d.verdicts.filter((v) => v.verdict === "supported").length,
    partial: d.verdicts.filter((v) => v.verdict === "partial").length,
    unsupported: d.verdicts.filter((v) => v.verdict === "unsupported").length + d.precheckFailed.length,
    claims: d.verdicts,
  };
}

async function baseline(q: Golden) {
  const client = new Anthropic();
  const t0 = Date.now();
  const model: ModelId = "claude-haiku-5-5";
  const r = await client.messages.create({
    model,
    max_tokens: 2500,
    system: "Help a product manager get up to speed. Answer concisely with the key facts, citing sources.",
    messages: [{ role: "user", content: q.question }],
    tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 5 }],
  });
  const text = r.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("");
  const searches = r.usage.server_tool_use?.web_search_requests ?? 0;
  const cost = costOf(model, r.usage.input_tokens, r.usage.output_tokens) + searches * 0.01;
  return { text, cost, ms: Date.now() - t0, searches };
}

async function main() {
  const runId = newId("run");
  startRun(runId, "eval", `eval ${golden.length} questions × ${models.join(", ")}`, judgeModel);
  const t0 = Date.now();
  const rows: Record<string, unknown>[] = [];
  const perQuestion: Record<string, unknown>[] = [];
  const claimLines = ["model,question_id,claim_id,verdict,reason,your_rating"];

  for (const model of models) {
    const acc = { questions: 0, supported: 0, claims: 0, covered: 0, keyPoints: 0, primary: 0, sources: 0, cost: 0, ms: 0, removed: 0, failed: 0, clarity: 0, jargon: 0 };
    for (const q of golden) {
      process.stdout.write(`${model} · ${q.id} … `);
      try {
        const p = await generatePath(q.question, { writerModel: model, useCache: false, runKind: "eval", verify: true, visitor: "eval" });
        const v = verifyStats(p.id);
        const cov = await coverage(runId, pathText(p), q.key_points);
        const claims = v.supported + v.partial + v.unsupported;
        acc.questions++;
        acc.supported += v.supported;
        acc.claims += claims;
        acc.covered += cov.covered;
        acc.keyPoints += q.key_points.length;
        acc.primary += p.sources.filter((s) => s.tier === 1).length;
        acc.sources += p.sources.length;
        acc.cost += p.meta.costUsd;
        acc.ms += p.meta.ms;
        acc.removed += p.meta.removedClaims;
        acc.clarity += cov.clarity;
        acc.jargon += cov.jargon.length;
        for (const c of v.claims) claimLines.push([model, q.id, c.claim_id, c.verdict, JSON.stringify(c.reason), ""].join(","));
        perQuestion.push({ model, id: q.id, pathId: p.id, status: p.status, claims, supported: v.supported, partial: v.partial, unsupported: v.unsupported, covered: cov.covered, keyPoints: q.key_points.length, coverageDetail: cov.detail, clarity: cov.clarity, unexplainedTerms: cov.jargon, cost: p.meta.costUsd, seconds: p.meta.ms / 1000 });
        console.log(`${v.supported}/${claims} supported, ${cov.covered}/${q.key_points.length} key points, clarity ${cov.clarity}/5, $${p.meta.costUsd.toFixed(4)}`);
      } catch (e) {
        acc.failed++;
        console.log("FAILED: " + (e instanceof Error ? e.message : e));
        perQuestion.push({ model, id: q.id, error: e instanceof Error ? e.message : String(e) });
      }
    }
    const n = Math.max(1, acc.questions);
    rows.push({
      model,
      questions: acc.questions,
      failed: acc.failed,
      supportRate: acc.claims ? acc.supported / acc.claims : 0,
      coverage: acc.keyPoints ? acc.covered / acc.keyPoints : 0,
      primaryShare: acc.sources ? acc.primary / acc.sources : 0,
      avgCost: acc.cost / n,
      avgSeconds: acc.ms / n / 1000,
      avgRemoved: acc.removed / n,
      avgClaims: acc.claims / n,
      clarity: acc.clarity / n,
      unexplainedPerPath: acc.jargon / n,
    });
  }

  let base: { coverage: number; avgCost: number; avgSeconds: number } | null = null;
  if (flag("--baseline")) {
    let covered = 0, kp = 0, cost = 0, ms = 0;
    for (const q of golden) {
      process.stdout.write(`baseline (built-in web search) · ${q.id} … `);
      try {
        const b = await baseline(q);
        const cov = await coverage(runId, b.text, q.key_points);
        covered += cov.covered; kp += q.key_points.length; cost += b.cost; ms += b.ms;
        perQuestion.push({ model: "baseline-web-search", id: q.id, covered: cov.covered, keyPoints: q.key_points.length, cost: b.cost, searches: b.searches });
        console.log(`${cov.covered}/${q.key_points.length} key points, $${b.cost.toFixed(4)}`);
      } catch (e) {
        console.log("FAILED: " + (e instanceof Error ? e.message : e));
      }
    }
    base = { coverage: kp ? covered / kp : 0, avgCost: cost / Math.max(1, golden.length), avgSeconds: ms / Math.max(1, golden.length) / 1000 };
  }

  const t = finishRun(runId, { status: "ok", ms: Date.now() - t0 });
  const settings = { stepThinking: process.env.HUGINN_STEP_THINKING ?? "off", verify: process.env.HUGINN_VERIFY ?? "on" };
  const out = { ranAt: new Date().toISOString(), judgeModel, golden: goldenFile.version ?? "unknown", settings, rows, baseline: base, perQuestion, judgeCost: t.c };
  const dir = path.join(__dirname, "results");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = out.ranAt.slice(0, 16).replace(/[:T]/g, "-");
  fs.writeFileSync(path.join(dir, `${stamp}.json`), JSON.stringify(out, null, 2));
  fs.writeFileSync(path.join(dir, "latest.json"), JSON.stringify(out, null, 2));
  fs.writeFileSync(path.join(dir, `${stamp}-claims.csv`), claimLines.join("\n"));

  console.log("\n| Writer | Claims supported | Key points covered | Clarity (1-5) | Unexplained terms/path | Claims/path | Primary sources | Removed/path | Cost/path | Time |");
  console.log("|---|---|---|---|---|---|---|---|---|---|");
  for (const r of rows as { model: string; supportRate: number; coverage: number; clarity: number; unexplainedPerPath: number; avgClaims: number; primaryShare: number; avgRemoved: number; avgCost: number; avgSeconds: number }[])
    console.log(`| ${r.model} | ${(r.supportRate * 100).toFixed(0)}% | ${(r.coverage * 100).toFixed(0)}% | ${r.clarity.toFixed(1)} | ${r.unexplainedPerPath.toFixed(1)} | ${r.avgClaims.toFixed(0)} | ${(r.primaryShare * 100).toFixed(0)}% | ${r.avgRemoved.toFixed(1)} | $${r.avgCost.toFixed(4)} | ${r.avgSeconds.toFixed(0)}s |`);
  if (base) console.log(`| baseline: built-in web search | – | ${(base.coverage * 100).toFixed(0)}% | – | – | $${base.avgCost.toFixed(4)} | ${base.avgSeconds.toFixed(0)}s |`);
  console.log(`\nSaved evals/results/${stamp}.json and a claims CSV for hand-checking the judge.`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
