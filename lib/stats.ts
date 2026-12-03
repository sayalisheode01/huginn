// SQL over the logs: powers the "How it works" numbers and the admin dashboard.
import fs from "node:fs";
import path from "node:path";
import { getDb } from "./db";

export function overview() {
  const db = getDb();
  const paths = db
    .prepare(
      `select count(*) n, avg(cost_usd) avg_cost, avg(ms) avg_ms, sum(cost_usd) total_cost
       from runs where kind in ('path','eval') and status in ('ok','insufficient_sources')`,
    )
    .get() as { n: number; avg_cost: number | null; avg_ms: number | null; total_cost: number | null };
  const all = db.prepare("select coalesce(sum(cost_usd),0) c from runs").get() as { c: number };
  const verify = db
    .prepare(
      `select detail from steps where step = 'verify_detail' order by id desc limit 200`,
    )
    .all() as { detail: string }[];
  let supported = 0, partial = 0, unsupported = 0;
  for (const r of verify) {
    const d = JSON.parse(r.detail) as { verdicts: { verdict: string }[]; precheckFailed: string[] };
    for (const v of d.verdicts) v.verdict === "supported" ? supported++ : v.verdict === "partial" ? partial++ : unsupported++;
    unsupported += d.precheckFailed.length;
  }
  const claims = supported + partial + unsupported;
  const feedback = db.prepare("select rating, count(*) n from feedback group by rating").all() as { rating: string; n: number }[];
  const tiers = db.prepare(`select detail from steps where step='search' and detail like '%tier1%' order by id desc limit 200`).all() as { detail: string }[];
  let s = 0, t1 = 0;
  for (const r of tiers) {
    const d = JSON.parse(r.detail) as { sources: number; tier1: number };
    s += d.sources; t1 += d.tier1;
  }
  return {
    paths: paths.n,
    avgCost: paths.avg_cost ?? 0,
    avgSeconds: (paths.avg_ms ?? 0) / 1000,
    totalSpend: all.c,
    claims,
    supportedRate: claims ? supported / claims : null,
    removedRate: claims ? unsupported / claims : null,
    primaryShare: s ? t1 / s : null,
    feedback: Object.fromEntries(feedback.map((f) => [f.rating, f.n])) as Record<string, number>,
  };
}

export function recentRuns(limit = 25) {
  return getDb()
    .prepare(
      `select id, kind, question, model, status, error, round(cost_usd, 5) cost_usd, ms, input_tokens, output_tokens, created_at
       from runs order by created_at desc limit ?`,
    )
    .all(limit) as {
    id: string; kind: string; question: string | null; model: string | null; status: string; error: string | null;
    cost_usd: number; ms: number; input_tokens: number; output_tokens: number; created_at: string;
  }[];
}

export function costByStep() {
  return getDb()
    .prepare(
      `select step, count(*) n, round(avg(cost_usd), 5) avg_cost, round(avg(ms)) avg_ms, round(avg(input_tokens)) avg_in, round(avg(output_tokens)) avg_out
       from steps where step in ('plan','search','write','verify','answer','label') group by step order by avg_cost desc`,
    )
    .all() as { step: string; n: number; avg_cost: number; avg_ms: number; avg_in: number; avg_out: number }[];
}

export function pendingDomains() {
  return getDb()
    .prepare("select domain, status, seen_count, example_url, example_title from domains order by status = 'pending' desc, seen_count desc limit 50")
    .all() as { domain: string; status: string; seen_count: number; example_url: string; example_title: string }[];
}

export function latestEval(): unknown | null {
  const file = path.resolve(/* turbopackIgnore: true */ process.cwd(), "evals/results/latest.json");
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}
