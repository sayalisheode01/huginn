// Local SQLite via Node's built-in module (no native install step).
// Every run, step, path, feedback and source decision is logged here:
// this is the raw material for evals, failure analysis and cost tracking.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config";

let db: DatabaseSync | null = null;

const SCHEMA = `
create table if not exists runs (
  id text primary key,
  kind text not null,            -- path | followup | label | eval
  question text,
  model text,
  status text,                   -- ok | insufficient_sources | error | cached | demo | limited
  error text,
  cost_usd real default 0,
  input_tokens integer default 0,
  output_tokens integer default 0,
  ms integer default 0,
  path_id text,
  visitor text,
  created_at text default (datetime('now'))
);
create table if not exists steps (
  id integer primary key autoincrement,
  run_id text not null,
  step text not null,            -- plan | search | rank | write | check | verify | answer | label
  model text,
  input_tokens integer default 0,
  output_tokens integer default 0,
  cost_usd real default 0,
  ms integer default 0,
  detail text,                   -- JSON
  created_at text default (datetime('now'))
);
create table if not exists paths (
  id text primary key,
  question text not null,
  question_norm text not null,
  model text,
  status text,
  json text not null,
  created_at text default (datetime('now'))
);
create index if not exists paths_norm on paths(question_norm, created_at);
create table if not exists feedback (
  id integer primary key autoincrement,
  path_id text,
  rating text,                   -- yes | partly | no
  visitor text,
  created_at text default (datetime('now'))
);
create table if not exists domains (
  domain text primary key,
  status text not null default 'pending',   -- pending | approved | rejected
  seen_count integer default 1,
  example_url text,
  example_title text,
  first_seen text default (datetime('now')),
  decided_at text
);
create table if not exists topics (
  url text primary key,
  title text not null,
  company text,
  kind text,                     -- Models | Products | Safety | Media | Other
  importance integer,            -- 1 minor, 2 notable, 3 major
  tier integer,
  published text,
  question text,
  path_id text,
  created_at text default (datetime('now'))
);
`;

export function getDb(): DatabaseSync {
  if (db) return db;
  const file = path.resolve(/* turbopackIgnore: true */ process.cwd(), config.dbPath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec("pragma journal_mode = wal;");
  db.exec(SCHEMA);
  return db;
}

export function newId(prefix: string) {
  return prefix + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function normalizeQuestion(q: string) {
  return q.toLowerCase().replace(/[^a-z0-9.\s]/g, " ").replace(/\s+/g, " ").trim();
}

export function approvedDomains(): string[] {
  return (getDb().prepare("select domain from domains where status = 'approved'").all() as { domain: string }[]).map(
    (r) => r.domain,
  );
}

export function rejectedDomains(): string[] {
  return (getDb().prepare("select domain from domains where status = 'rejected'").all() as { domain: string }[]).map(
    (r) => r.domain,
  );
}

export function notePendingDomain(domain: string, url: string, title: string) {
  if (!domain) return;
  getDb()
    .prepare(
      `insert into domains (domain, example_url, example_title) values (?, ?, ?)
       on conflict(domain) do update set seen_count = seen_count + 1`,
    )
    .run(domain, url, title);
}

export function logStep(
  runId: string,
  step: string,
  data: { model?: string; inputTokens?: number; outputTokens?: number; costUsd?: number; ms?: number; detail?: unknown },
) {
  getDb()
    .prepare(
      "insert into steps (run_id, step, model, input_tokens, output_tokens, cost_usd, ms, detail) values (?,?,?,?,?,?,?,?)",
    )
    .run(
      runId,
      step,
      data.model ?? null,
      data.inputTokens ?? 0,
      data.outputTokens ?? 0,
      data.costUsd ?? 0,
      data.ms ?? 0,
      data.detail === undefined ? null : JSON.stringify(data.detail),
    );
}

export function startRun(id: string, kind: string, question: string | null, model: string | null, visitor?: string) {
  getDb()
    .prepare("insert into runs (id, kind, question, model, visitor, status) values (?,?,?,?,?,?)")
    .run(id, kind, question, model, visitor ?? null, "running");
}

export function finishRun(
  id: string,
  data: { status: string; error?: string; pathId?: string; ms: number },
) {
  const t = getDb()
    .prepare(
      "select coalesce(sum(cost_usd),0) c, coalesce(sum(input_tokens),0) i, coalesce(sum(output_tokens),0) o from steps where run_id = ?",
    )
    .get(id) as { c: number; i: number; o: number };
  getDb()
    .prepare(
      "update runs set status=?, error=?, path_id=?, ms=?, cost_usd=?, input_tokens=?, output_tokens=? where id=?",
    )
    .run(data.status, data.error ?? null, data.pathId ?? null, data.ms, t.c, t.i, t.o, id);
  return t;
}
