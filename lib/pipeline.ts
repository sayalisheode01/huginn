// The Huginn pipeline: plan → retrieve → rank → write → check → verify → save.
// Each step reports progress (shown live in the UI) and is logged for evals.
import { config, type ModelId } from "./config";
import { callStructured } from "./llm";
import { exaSearch, type ExaResult } from "./exa";
import { BLOCKED_DOMAINS, classifyOpen, hostOf, tier1Domains } from "./sources";
import { selectPassages, splitIntoPassages } from "./passages";
import { checkCards, significantNumbers } from "./checks";
import {
  approvedDomains,
  finishRun,
  getDb,
  logStep,
  newId,
  normalizeQuestion,
  notePendingDomain,
  rejectedDomains,
  startRun,
} from "./db";
import {
  PLAN_SCHEMA,
  PLAN_SYSTEM,
  VERIFY_SCHEMA,
  VERIFY_SYSTEM,
  WRITE_SCHEMA,
  writeSystem,
  PROMPT_VERSION,
  type Level,
} from "./prompts";
import type { Card, Conflict, LearningPath, Passage, ProgressEvent, Source } from "./types";

export interface GenerateOptions {
  visitor?: string;
  level?: Level;
  writerModel?: ModelId;
  verify?: boolean;
  useCache?: boolean;
  onProgress?: (e: ProgressEvent) => void;
  runKind?: string; // "path" (default) or "eval"
}

interface Plan {
  topic: string;
  is_recent_news: boolean;
  focus: string;
  skipped: string[];
  sub_questions: { question: string; search_query: string }[];
}
interface Written {
  status: "ok" | "insufficient_sources";
  title: string;
  key_facts?: { fact: string; passage_ids: string[] }[];
  cards: Card[];
  conflicts: Conflict[];
  recap: string[];
}

/** Which key facts' numbers didn't make it into the cards. Names are not checked (too fuzzy). */
export function keyFactsCheck(w: Pick<Written, "key_facts" | "cards">) {
  const cardText = w.cards.map((c) => [c.lede, ...c.points.map((p) => p.text)].join(" ")).join(" ");
  const inCards = new Set(significantNumbers(cardText));
  const facts = (w.key_facts ?? []).map((k) => {
    const missingNumbers = significantNumbers(k.fact).filter((n) => !inCards.has(n));
    return { fact: k.fact, missingNumbers };
  });
  return { listed: facts.length, droppedNumbers: facts.filter((f) => f.missingNumbers.length).length, facts };
}

/** Passage text plus its source header (publisher, date, title): what the writer saw, so checks see it too. */
function withSourceHeader(passages: Passage[], sources: Source[]): Passage[] {
  const src = new Map(sources.map((s) => [s.id, s]));
  return passages.map((p) => {
    const s = src.get(p.sourceId);
    const date = s?.publishedDate ? s.publishedDate.slice(0, 10) : "date unknown";
    return { ...p, text: `[${s?.label ?? ""} · published ${date} · "${s?.title ?? ""}"]\n${p.text}` };
  });
}

export function today() {
  return new Date().toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric" });
}

export function findCachedPath(question: string, model: string): LearningPath | null {
  const row = getDb()
    .prepare(
      `select json from paths where question_norm = ? and model = ? and status = 'ok'
       and created_at >= datetime('now', ?) order by created_at desc limit 1`,
    )
    .get(normalizeQuestion(question), model, `-${config.cacheHours} hours`) as { json: string } | undefined;
  if (!row) return null;
  const p = JSON.parse(row.json) as LearningPath;
  // Paths written with older prompts aren't reused.
  return p.meta.promptVersion === PROMPT_VERSION ? p : null;
}

export function getPath(id: string): LearningPath | null {
  const row = getDb().prepare("select json from paths where id = ?").get(id) as { json: string } | undefined;
  return row ? (JSON.parse(row.json) as LearningPath) : null;
}

export async function generatePath(question: string, opts: GenerateOptions = {}): Promise<LearningPath> {
  const emit = opts.onProgress ?? (() => {});
  const level = opts.level ?? "new";
  const writerModel = opts.writerModel ?? config.writerModel();
  const doVerify = opts.verify ?? config.verify;
  const t0 = Date.now();

  if (opts.useCache !== false) {
    const cached = findCachedPath(question, writerModel);
    if (cached) {
      const runId = newId("run");
      startRun(runId, opts.runKind ?? "path", question, writerModel, opts.visitor);
      finishRun(runId, { status: "cached", pathId: cached.id, ms: Date.now() - t0 });
      const hit = { ...cached, meta: { ...cached.meta, cached: true } };
      emit({ type: "step", step: "cache", detail: "Found a path made in the last day" });
      emit({ type: "done", path: hit });
      return hit;
    }
  }

  const runId = newId("run");
  startRun(runId, opts.runKind ?? "path", question, writerModel, opts.visitor);
  try {
    // 1. PLAN
    emit({ type: "step", step: "plan", detail: "Breaking your question into parts" });
    const plan = (
      await callStructured<Plan>({
        runId,
        step: "plan",
        model: config.plannerModel(),
        system: PLAN_SYSTEM,
        user: `Today is ${today()}.\nQuestion: ${question}`,
        schema: PLAN_SCHEMA,
        thinking: config.pathThinking ? "default" : "off",
        maxTokens: 800,
      })
    ).data;
    logStep(runId, "plan_detail", { detail: plan });
    const subs = plan.sub_questions.slice(0, 4);
    emit({ type: "step", step: "plan", detail: subs.map((s) => s.question).join(" · ") });

    // 2. RETRIEVE
    emit({ type: "step", step: "search", detail: `Searching the web for ${subs.length + 1} queries` });
    const approved = approvedDomains();
    const rejected = rejectedDomains();
    const start = new Date(Date.now() - config.searchDays * 864e5).toISOString();
    const t1 = Date.now();
    const searches = await Promise.all([
      // Primary-only search on the whole question, so company sources are always considered.
      exaSearch({
        // Privacy: send the planned topic, not the visitor's own wording.
        query: plan.focus || plan.topic,
        includeDomains: tier1Domains(),
        startPublishedDate: plan.is_recent_news ? start : undefined,
        numResults: config.resultsPerQuery,
        maxCharacters: config.maxCharsPerPage,
      }),
      // One search per sub-question across the open web (minus social media and rejected domains).
      // Trusted sources rank higher; everything is still checked claim by claim.
      ...subs.map((s) =>
        exaSearch({
          query: s.search_query,
          excludeDomains: [...BLOCKED_DOMAINS, ...rejected],
          startPublishedDate: plan.is_recent_news ? start : undefined,
          numResults: config.resultsPerQuery,
          maxCharacters: config.maxCharsPerPage,
        }),
      ),
    ]);
    const searchCost = searches.reduce((a, s) => a + s.costUsd, 0);

    // Eval trace: everything search returned, so evals can see where a fact got lost.
    const traceSearchText = opts.runKind === "eval" ? (searches.flatMap((s) => s.results) as ExaResult[]).map((r) => `${r.title ?? ""}\n${r.text ?? ""}`).join("\n\n") : "";
    const seen = new Set<string>();
    const sources: Source[] = [];
    const raw: { sourceId: string; text: string }[] = [];
    let excluded = 0;
    for (const r of searches.flatMap((s) => s.results) as ExaResult[]) {
      const url = r.url.split("#")[0];
      if (seen.has(url)) continue;
      seen.add(url);
      const rule = classifyOpen(url, approved, rejected);
      if (!rule) {
        excluded++;
        continue;
      }
      if (!r.text || r.text.length < 80) continue;
      // Web (Tier 3) domains go to the review queue, where they can be promoted to trusted or blocked.
      if (rule.tier === 3) notePendingDomain(rule.domain, url, r.title ?? "");
      const id = "S" + (sources.length + 1);
      sources.push({
        id,
        url,
        title: r.title || hostOf(url),
        label: rule.label,
        tier: rule.tier,
        independent: rule.independent,
        publishedDate: r.publishedDate,
      });
      for (const p of splitIntoPassages(r.text, config.passageChars)) raw.push({ sourceId: id, text: p });
    }
    logStep(runId, "search", {
      costUsd: searchCost,
      ms: Date.now() - t1,
      detail: {
        queries: [plan.focus || plan.topic, ...subs.map((s) => s.search_query)],
        results: searches.reduce((a, s) => a + s.results.length, 0),
        sources: sources.length,
        tier1: sources.filter((s) => s.tier === 1).length,
        tier3: sources.filter((s) => s.tier === 3).length,
        excluded,
      },
    });
    emit({
      type: "step",
      step: "search",
      detail: `${sources.length} sources (${sources.filter((s) => s.tier === 1).length} from the companies themselves, ${sources.filter((s) => s.tier === 3).length} other web pages)`,
    });

    // 3. RANK
    const passages = selectPassages(
      sources,
      raw,
      [question, ...subs.map((s) => s.question)],
      config.passagesPerSubQuestion,
      config.maxPassages,
    );
    const usedSourceIds = new Set(passages.map((p) => p.sourceId));
    logStep(runId, "rank", { detail: { candidates: raw.length, selected: passages.length, sources: usedSourceIds.size } });
    emit({ type: "step", step: "rank", detail: `Picked the ${passages.length} most relevant passages` });

    if (!passages.length) {
      const path = finalize(runId, question, writerModel, t0, plan, {
        status: "insufficient_sources",
        title: plan.topic,
        cards: [],
        conflicts: [],
        recap: [],
      }, [], [], 0, 0);
      emit({ type: "done", path });
      return path;
    }

    // 4. WRITE
    emit({ type: "step", step: "write", detail: "Writing cards from the sources" });
    const srcById = new Map(sources.map((s) => [s.id, s]));
    const passageBlock = passages
      .map((p) => {
        const s = srcById.get(p.sourceId)!;
        const tier = s.tier === 1 ? "Tier 1 primary" : s.tier === 3 ? "Tier 3 other web" : s.independent ? "Tier 2 independent evaluator" : "Tier 2";
        const date = s.publishedDate ? s.publishedDate.slice(0, 10) : "date unknown";
        return `[${p.id}] [${tier}] ${s.label} · ${date} · "${s.title}"\n${p.text}`;
      })
      .join("\n\n");
    const written = (
      await callStructured<Written>({
        runId,
        step: "write",
        model: writerModel,
        system: writeSystem(level, today(), plan.focus || question, config.pointsPerCard),
        user: `Question: ${question}\n\nSub-questions to cover:\n${subs.map((s, i) => `${i + 1}. ${s.question}`).join("\n")}\n\nPassages:\n\n${passageBlock}`,
        schema: WRITE_SCHEMA,
        thinking: config.pathThinking ? "default" : "off",
        // 6000 was too low on the first live run (cut off at 6000). Output tokens are cheap on Haiku.
        maxTokens: 16000,
      })
    ).data;

    // 5. CHECK (code)
    emit({ type: "step", step: "check", detail: "Checking every citation and number" });
    // Checks and the verifier see each passage with its source header (publisher, date, title),
    // because the writer was given those too. Found on the first live run: dates came from the
    // header, so header-less checks flagged correct dates as unsupported.
    const checkedPassages = withSourceHeader(passages, sources);
    const check = checkCards(written.cards, checkedPassages);
    logStep(runId, "check", { detail: check });
    // Did every key fact the writer listed make it into the cards? (Observability: logged, not enforced.)
    logStep(runId, "key_facts", { detail: keyFactsCheck(written) });

    const cardText = (cards: Card[]) => cards.map((c) => [c.heading, c.lede, ...c.points.map((p) => p.text)].join("\n")).join("\n\n");
    const traceBeforeVerify = cardText(written.cards) + "\n\nRecap: " + written.recap.join(" ");

    // 6. VERIFY (second model call) and prune
    let removed = 0;
    if (doVerify) {
      emit({ type: "step", step: "verify", detail: `Fact-checking ${check.claims} claims against their sources` });
      removed = await verifyAndPrune(runId, written.cards, checkedPassages);
    } else {
      removed = pruneWithoutVerify(written.cards);
    }
    written.cards = written.cards.filter((c) => c.lede || c.points.length);
    // Conflicts may only reference passages that exist.
    const pids = new Set(passages.map((p) => p.id));
    written.conflicts = written.conflicts
      .map((c) => ({ ...c, claims: c.claims.filter((cl) => cl.passage_ids.some((id) => pids.has(id))) }))
      .filter((c) => c.claims.length >= 2);

    if (opts.runKind === "eval") {
      logStep(runId, "trace", {
        detail: {
          search: traceSearchText,
          passages: passages.map((p) => p.text).join("\n\n"),
          keyFacts: (written.key_facts ?? []).map((k) => k.fact).join("\n"),
          cards: traceBeforeVerify,
          pointsPerCard: config.pointsPerCard,
        },
      });
    }
    const path = finalize(runId, question, writerModel, t0, plan, written, sources, passages, check.claims, removed);
    emit({ type: "done", path });
    return path;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    finishRun(runId, { status: "error", error: message, ms: Date.now() - t0 });
    // Attach the run ID so the UI can link straight to this run's log.
    throw Object.assign(err instanceof Error ? err : new Error(message), { runId });
  }
}

function pruneWithoutVerify(cards: Card[]): number {
  let removed = 0;
  for (const c of cards) {
    const before = c.points.length;
    c.points = c.points.filter((p) => !p.issues?.length || (p.issues.length === 1 && p.issues[0] === "unknown_passage" && p.passage_ids.length));
    c.points.forEach((p) => (p.verdict = "not_checked"));
    removed += before - c.points.length;
    if (!c.lede_passage_ids.length) {
      const promote = c.points.shift();
      c.lede = promote?.text ?? "";
      c.lede_passage_ids = promote?.passage_ids ?? [];
      removed++;
    }
  }
  return removed;
}

async function verifyAndPrune(runId: string, cards: Card[], passages: Passage[]): Promise<number> {
  const byId = new Map(passages.map((p) => [p.id, p]));
  type Claim = { id: string; text: string; ids: string[]; synthesis: boolean; note?: string };
  const claims: Claim[] = [];
  cards.forEach((c, ci) => {
    claims.push({ id: `C${ci}-L`, text: c.lede, ids: c.lede_passage_ids, synthesis: false });
    c.points.forEach((p, pi) =>
      claims.push({
        id: `C${ci}-P${pi}`,
        text: p.text,
        ids: p.passage_ids,
        synthesis: p.synthesis,
        note: p.issues?.includes("number_not_in_source") ? "Automated check: a number in this claim was not found in its passages." : undefined,
      }),
    );
  });
  // Claims with no usable citation fail without spending a model call.
  const toCheck = claims.filter((c) => c.ids.length);
  const block = toCheck
    .map(
      (c) =>
        `### ${c.id}${c.synthesis ? " (INTERPRETATION)" : ""}\nClaim: ${c.text}\n${c.note ? c.note + "\n" : ""}Cited passages:\n${c.ids
          .map((id) => `[${id}] ${byId.get(id)?.text ?? ""}`)
          .join("\n")}`,
    )
    .join("\n\n");
  const res = await callStructured<{ verdicts: { claim_id: string; verdict: "supported" | "partial" | "unsupported"; reason: string }[] }>({
    runId,
    step: "verify",
    model: config.verifierModel(),
    system: VERIFY_SYSTEM,
    user: block,
    schema: VERIFY_SCHEMA,
    maxTokens: 4000,
  });
  const verdict = new Map(res.data.verdicts.map((v) => [v.claim_id, v]));
  logStep(runId, "verify_detail", {
    detail: {
      verdicts: res.data.verdicts,
      precheckFailed: claims.filter((c) => !c.ids.length).map((c) => c.id),
    },
  });

  let removed = 0;
  cards.forEach((c, ci) => {
    const kept = [];
    for (let pi = 0; pi < c.points.length; pi++) {
      const p = c.points[pi];
      const v = verdict.get(`C${ci}-P${pi}`);
      if (!p.passage_ids.length || !v || v.verdict === "unsupported") {
        removed++;
        continue;
      }
      p.verdict = v.verdict;
      kept.push(p);
    }
    c.points = kept;
    const lv = verdict.get(`C${ci}-L`);
    if (!c.lede_passage_ids.length || !lv || lv.verdict === "unsupported") {
      removed++;
      const promote = c.points.shift();
      c.lede = promote?.text ?? "";
      c.lede_passage_ids = promote?.passage_ids ?? [];
    }
  });
  return removed;
}

function finalize(
  runId: string,
  question: string,
  model: string,
  t0: number,
  plan: Plan,
  w: Written,
  sources: Source[],
  passages: Passage[],
  checked: number,
  removed: number,
): LearningPath {
  // Keep only passages and sources that are actually cited.
  const cited = new Set<string>();
  for (const c of w.cards) {
    c.lede_passage_ids.forEach((id) => cited.add(id));
    c.points.forEach((p) => p.passage_ids.forEach((id) => cited.add(id)));
  }
  for (const cf of w.conflicts) cf.claims.forEach((cl) => cl.passage_ids.forEach((id) => cited.add(id)));
  const usedPassages = passages.filter((p) => cited.has(p.id));
  const usedSources = sources.filter((s) => usedPassages.some((p) => p.sourceId === s.id));
  const status = w.status === "ok" && w.cards.length ? "ok" : "insufficient_sources";
  const id = newId("path");
  const ms = Date.now() - t0;
  const totals = finishRun(runId, { status, pathId: id, ms });
  const path: LearningPath = {
    id,
    question,
    status,
    title: w.title,
    cards: w.cards,
    recap: w.recap.slice(0, 3),
    conflicts: w.conflicts,
    sources: usedSources,
    passages: usedPassages,
    meta: {
      model, createdAt: new Date().toISOString(), costUsd: totals.c, ms, removedClaims: removed, checkedClaims: checked, runId,
      promptVersion: PROMPT_VERSION, focus: plan.focus, skipped: plan.skipped.slice(0, 5),
    },
  };
  getDb()
    .prepare("insert into paths (id, question, question_norm, model, status, json) values (?,?,?,?,?,?)")
    .run(id, question, normalizeQuestion(question), model, status, JSON.stringify(path));
  return path;
}
