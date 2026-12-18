// Follow-up questions: classic RAG over the path's own saved passages.
// Answers stay consistent with the path and need no new web search.
import { config } from "./config";
import { callStructured } from "./llm";
import { topPassagesFor } from "./passages";
import { checkClaim } from "./checks";
import { finishRun, newId, startRun } from "./db";
import { FOLLOWUP_SCHEMA, followupSystem, type Level } from "./prompts";
import { getPath, today } from "./pipeline";
import type { FollowupAnswer, Point } from "./types";

export async function answerFollowup(
  pathId: string,
  cardIndex: number,
  question: string,
  opts: { visitor?: string; level?: Level } = {},
): Promise<FollowupAnswer> {
  const path = getPath(pathId);
  if (!path) throw new Error("That path no longer exists.");
  const card = path.cards[cardIndex];
  const runId = newId("run");
  const model = config.followupModel();
  const t0 = Date.now();
  startRun(runId, "followup", question, model, opts.visitor);
  try {
    // Retrieve: rank the path's passages against the question plus the card it's about.
    const context = card ? `${card.heading}. ${card.lede}` : "";
    const candidates = topPassagesFor(path.passages, `${question} ${context}`, 6);
    if (!candidates.length) {
      finishRun(runId, { status: "ok", pathId, ms: Date.now() - t0 });
      return { question, can_answer: false, points: [], costUsd: 0 };
    }
    const srcById = new Map(path.sources.map((s) => [s.id, s]));
    const block = candidates
      .map((p) => {
        const s = srcById.get(p.sourceId);
        return `[${p.id}] [${s?.tier === 1 ? "Tier 1 primary" : "Tier 2"}] ${s?.label ?? ""} · ${s?.publishedDate?.slice(0, 10) ?? "date unknown"}\n${p.text}`;
      })
      .join("\n\n");
    const res = await callStructured<{ can_answer: boolean; points: Point[] }>({
      runId,
      step: "answer",
      model,
      system: followupSystem(opts.level ?? "new", today()),
      user: `The reader is on this card: "${context}"\n\nTheir question: ${question}\n\nPassages:\n\n${block}`,
      schema: FOLLOWUP_SCHEMA,
        thinking: config.fastSteps ? "off" : "default",
      maxTokens: 1200,
    });
    // Code checks: drop any point without a valid citation or with numbers not in its sources.
    const byId = new Map(path.passages.map((p) => [p.id, p]));
    const points = res.data.points
      .map((p) => {
        const r = checkClaim(p.text, p.passage_ids, false, byId);
        return { ...p, passage_ids: r.ids, issues: r.issues, synthesis: false, verdict: "not_checked" as const };
      })
      .filter((p) => p.passage_ids.length && !p.issues.includes("number_not_in_source"));
    const t = finishRun(runId, { status: "ok", pathId, ms: Date.now() - t0 });
    return { question, can_answer: res.data.can_answer && points.length > 0, points, costUsd: t.c };
  } catch (err) {
    finishRun(runId, { status: "error", error: err instanceof Error ? err.message : String(err), ms: Date.now() - t0 });
    throw err;
  }
}
