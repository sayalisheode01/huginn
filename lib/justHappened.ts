// "Just happened": find recent announcements on company sites, have Claude
// label kind and importance, and pre-build paths for the top topics so every
// visitor gets them instantly (and they cost nothing extra per view).
import { config } from "./config";
import { exaSearch } from "./exa";
import { callStructured } from "./llm";
import { COMPANIES, classify, tier1Domains, type Company } from "./sources";
import { finishRun, getDb, logStep, newId, startRun } from "./db";
import { LABEL_SCHEMA, LABEL_SYSTEM } from "./prompts";
import { generatePath } from "./pipeline";

export interface Topic {
  url: string;
  title: string;
  company: Company;
  kind: string;
  importance: number;
  tier: number;
  published: string | null;
  question: string;
  path_id: string | null;
}

const QUERIES: Record<string, string> = {
  Anthropic: "Anthropic announces new Claude model or feature",
  OpenAI: "OpenAI announces new model or product",
  Google: "Google announces new Gemini model or AI feature",
  "Open models": "new open-weight AI model release",
};

export async function ingest(days = 30, log: (s: string) => void = console.log) {
  const runId = newId("run");
  const t0 = Date.now();
  startRun(runId, "label", "just-happened ingest", config.labelModel());
  const db = getDb();
  const start = new Date(Date.now() - days * 864e5).toISOString();
  const found: { id: string; url: string; title: string; snippet: string; company: Company; published?: string }[] = [];
  let searchCost = 0;
  for (const company of COMPANIES) {
    const { results, costUsd } = await exaSearch({
      query: QUERIES[company],
      includeDomains: tier1Domains(company),
      startPublishedDate: start,
      numResults: 10,
      text: false,
      highlights: true,
    });
    searchCost += costUsd;
    for (const r of results) {
      const exists = db.prepare("select 1 from topics where url = ?").get(r.url);
      if (exists || !classify(r.url)) continue;
      found.push({
        id: "T" + found.length,
        url: r.url,
        title: r.title ?? r.url,
        snippet: (r.highlights ?? []).join(" ").slice(0, 500),
        company,
        published: r.publishedDate,
      });
    }
    log(`${company}: ${results.length} results`);
  }
  logStep(runId, "search", { costUsd: searchCost, detail: { new: found.length } });
  if (!found.length) {
    finishRun(runId, { status: "ok", ms: Date.now() - t0 });
    log("No new announcements.");
    return { added: 0 };
  }
  const res = await callStructured<{
    items: { id: string; keep: boolean; kind: string; importance: number; title: string; question: string }[];
  }>({
    runId,
    step: "label",
    model: config.labelModel(),
    system: LABEL_SYSTEM,
    user: found
      .map((f) => `${f.id} | ${f.company} | ${f.published?.slice(0, 10) ?? "?"} | ${f.title}\n${f.snippet}`)
      .join("\n\n"),
    schema: LABEL_SCHEMA,
        thinking: config.fastSteps ? "off" : "default",
    maxTokens: 4000,
  });
  let added = 0;
  for (const item of res.data.items) {
    const f = found.find((x) => x.id === item.id);
    if (!f || !item.keep) continue;
    db.prepare(
      "insert or ignore into topics (url, title, company, kind, importance, tier, published, question) values (?,?,?,?,?,?,?,?)",
    ).run(f.url, item.title, f.company, item.kind, item.importance, 1, f.published ?? null, item.question);
    added++;
  }
  finishRun(runId, { status: "ok", ms: Date.now() - t0 });
  log(`Labeled ${found.length}, kept ${added}.`);
  return { added };
}

export function listTopics(days = 60): Topic[] {
  return getDb()
    .prepare(
      `select url, title, company, kind, importance, tier, published, question, path_id from topics
       where coalesce(published, created_at) >= datetime('now', ?) order by importance desc, published desc limit 40`,
    )
    .all(`-${days} days`) as unknown as Topic[];
}

/** Pre-build paths for the top topics that don't have one yet. */
export async function pregenerate(n = 3, log: (s: string) => void = console.log) {
  const todo = getDb()
    .prepare(
      `select url, question from topics where path_id is null
       and coalesce(published, created_at) >= datetime('now', '-14 days')
       order by importance desc, published desc limit ?`,
    )
    .all(n) as { url: string; question: string }[];
  for (const t of todo) {
    log(`Building path: ${t.question}`);
    try {
      const path = await generatePath(t.question, { useCache: true, visitor: "scheduler" });
      getDb().prepare("update topics set path_id = ? where url = ?").run(path.id, t.url);
      log(`  done: ${path.status}, $${path.meta.costUsd.toFixed(4)}`);
    } catch (e) {
      log(`  failed: ${e instanceof Error ? e.message : e}`);
    }
  }
}
