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
      `select id, kind, question, model, status, error, round(cost_usd, 5) cost_usd, ms, input_tokens, output_tokens, created_at, path_id
       from runs order by created_at desc limit ?`,
    )
    .all(limit) as {
    id: string; kind: string; question: string | null; model: string | null; status: string; error: string | null;
    cost_usd: number; ms: number; input_tokens: number; output_tokens: number; created_at: string; path_id: string | null;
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

// ---------- Cost ----------
export function costSummary() {
  const db = getDb();
  const one = <T,>(sql: string, ...a: (string | number)[]) => db.prepare(sql).get(...a) as T;
  const total = one<{ c: number }>("select coalesce(sum(cost_usd),0) c from steps");
  const claude = one<{ c: number }>("select coalesce(sum(cost_usd),0) c from steps where model like 'claude%'");
  const search = one<{ c: number }>("select coalesce(sum(cost_usd),0) c from steps where step = 'search'");
  const last7 = one<{ c: number }>("select coalesce(sum(cost_usd),0) c from steps where created_at >= datetime('now','-7 days')");
  const okPaths = one<{ n: number; avg: number | null; avg_claude: number | null; avg_search: number | null }>(
    `select count(*) n, avg(r.cost_usd) avg,
       avg((select coalesce(sum(s.cost_usd),0) from steps s where s.run_id = r.id and s.model like 'claude%')) avg_claude,
       avg((select coalesce(sum(s.cost_usd),0) from steps s where s.run_id = r.id and s.step = 'search')) avg_search
     from runs r where r.kind = 'path' and r.status = 'ok'`,
  );
  const failed = one<{ n: number; c: number }>("select count(*) n, coalesce(sum(cost_usd),0) c from runs where status = 'error'");
  const cached = one<{ n: number }>("select count(*) n from runs where status = 'cached'");
  const byKind = db
    .prepare("select kind, count(*) n, coalesce(sum(cost_usd),0) c from runs group by kind order by c desc")
    .all() as { kind: string; n: number; c: number }[];
  const byDay = db
    .prepare(
      `select date(created_at) day, coalesce(sum(case when step='search' then cost_usd end),0) search,
         coalesce(sum(case when model like 'claude%' then cost_usd end),0) claude
       from steps where created_at >= date('now','-13 days') group by day order by day`,
    )
    .all() as { day: string; search: number; claude: number }[];
  return {
    total: total.c,
    claude: claude.c,
    search: search.c,
    last7: last7.c,
    paths: okPaths.n,
    avgPath: okPaths.avg ?? 0,
    avgPathClaude: okPaths.avg_claude ?? 0,
    avgPathSearch: okPaths.avg_search ?? 0,
    failedRuns: failed.n,
    failedCost: failed.c,
    cachedRuns: cached.n,
    byKind,
    byDay,
  };
}

export function recentErrors(limit = 10) {
  return getDb()
    .prepare("select id, kind, question, error, cost_usd, created_at from runs where status = 'error' order by created_at desc limit ?")
    .all(limit) as { id: string; kind: string; question: string | null; error: string; cost_usd: number; created_at: string }[];
}

// ---------- Lineage of one run ----------
export interface TraceStep {
  id: number; step: string; model: string | null; input_tokens: number; output_tokens: number;
  cost_usd: number; ms: number; created_at: string; detail: Record<string, unknown> | null;
}
export function runTrace(id: string) {
  const db = getDb();
  const run = db.prepare("select * from runs where id = ?").get(id) as
    | { id: string; kind: string; question: string | null; model: string | null; status: string; error: string | null;
        cost_usd: number; input_tokens: number; output_tokens: number; ms: number; path_id: string | null; visitor: string | null; created_at: string }
    | undefined;
  if (!run) return null;
  const steps = (db.prepare("select * from steps where run_id = ? order by id").all(id) as (Omit<TraceStep, "detail"> & { detail: string | null })[])
    .map((s) => ({ ...s, detail: s.detail ? (JSON.parse(s.detail) as Record<string, unknown>) : null }));
  const feedback = run.path_id
    ? (db.prepare("select rating, created_at from feedback where path_id = ?").all(run.path_id) as { rating: string; created_at: string }[])
    : [];
  const followups = run.path_id
    ? (db.prepare("select id, question, status, cost_usd, created_at from runs where kind = 'followup' and path_id = ? order by created_at").all(run.path_id) as
        { id: string; question: string; status: string; cost_usd: number; created_at: string }[])
    : [];
  return { run, steps, feedback, followups };
}
