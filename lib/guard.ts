// Guardrails that protect the budget once other people can use Huginn.
import { createHash } from "node:crypto";
import { config } from "./config";
import { getDb } from "./db";

/** Anonymous visitor ID: a salted hash of the IP, never the IP itself. */
export function visitorId(ip: string | null | undefined): string {
  const salt = process.env.HUGINN_SALT ?? "huginn-local";
  return createHash("sha256").update(salt + (ip ?? "local")).digest("hex").slice(0, 16);
}

export function checkLimits(visitor: string): { ok: true } | { ok: false; reason: string } {
  const db = getDb();
  const mine = db
    .prepare(
      "select count(*) n from runs where kind='path' and visitor=? and status not in ('cached','limited') and created_at >= date('now')",
    )
    .get(visitor) as { n: number };
  if (mine.n >= config.perVisitorDailyPaths)
    return {
      ok: false,
      reason: `You've made ${config.perVisitorDailyPaths} new paths today, the daily limit. Pick a topic from "Just happened" or come back tomorrow.`,
    };
  const all = db
    .prepare(
      "select count(*) n from runs where kind='path' and status not in ('cached','limited') and created_at >= date('now')",
    )
    .get() as { n: number };
  if (all.n >= config.globalDailyPaths)
    return { ok: false, reason: "Huginn hit its daily budget. Topics in \"Just happened\" still work." };
  return { ok: true };
}
