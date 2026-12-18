// Document processing + ranking.
// Pages are split into ~700-character passages so Claude sees only the
// relevant parts (cheaper, and citations point at a specific passage).
// Ranking is BM25 keyword scoring, boosted for primary sources and freshness.
import type { Passage, Source } from "./types";

export function splitIntoPassages(text: string, maxChars: number): string[] {
  const clean = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const paras = clean.split(/\n\s*\n|\n(?=#)/).map((p) => p.trim()).filter((p) => p.length > 40);
  const out: string[] = [];
  let cur = "";
  for (const p of paras) {
    if (p.length > maxChars) {
      if (cur) out.push(cur), (cur = "");
      // split long paragraphs on sentence boundaries
      const sentences = p.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) ?? [p];
      let buf = "";
      for (const s of sentences) {
        if ((buf + s).length > maxChars && buf) out.push(buf.trim()), (buf = "");
        buf += s;
      }
      if (buf.trim()) out.push(buf.trim());
      continue;
    }
    if ((cur + "\n" + p).length > maxChars && cur) out.push(cur), (cur = "");
    cur = cur ? cur + "\n" + p : p;
  }
  if (cur) out.push(cur);
  return out;
}

const STOP = new Set(
  "a an and are as at be by for from has have how in is it its of on or that the this to was were what when which who why will with does did do vs versus about into than then them they their our your you".split(
    " ",
  ),
);
export function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9.\s-]/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^[.-]+|[.-]+$/g, ""))
    .filter((t) => t.length > 1 && !STOP.has(t));
}

export interface Bm25Index {
  docs: string[][];
  df: Map<string, number>;
  avgLen: number;
}
export function buildIndex(texts: string[]): Bm25Index {
  const docs = texts.map(tokenize);
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const avgLen = docs.reduce((a, d) => a + d.length, 0) / Math.max(1, docs.length);
  return { docs, df, avgLen };
}
export function bm25(index: Bm25Index, query: string, k1 = 1.4, b = 0.75): number[] {
  const q = tokenize(query);
  const N = index.docs.length;
  return index.docs.map((d) => {
    const tf = new Map<string, number>();
    for (const t of d) tf.set(t, (tf.get(t) ?? 0) + 1);
    let s = 0;
    for (const t of q) {
      const f = tf.get(t);
      if (!f) continue;
      const n = index.df.get(t) ?? 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.length) / index.avgLen)));
    }
    return s;
  });
}

// Passages that state hard facts (prices, percentages, dates) rank a bit higher. Added 18 Dec after
// eval traces showed facts like "$8 / $40" found by search but cut before the writer saw them.
const FACT_RE = /\$\s?\d|\d+(\.\d+)?\s?%|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b/i;
export function factBoost(text: string): number {
  return FACT_RE.test(text) ? 1.25 : 1;
}

/** Boosts: primary sources and recent pages rank higher. */
export function boost(source: Source, now = Date.now()): number {
  let m = source.tier === 1 ? 1.5 : source.tier === 2 ? 1 : 0.85;
  if (source.publishedDate) {
    const days = (now - Date.parse(source.publishedDate)) / 864e5;
    if (!Number.isNaN(days)) m *= days < 14 ? 1.2 : days < 60 ? 1.1 : 1;
  }
  return m;
}

/**
 * Pick the best passages for each sub-question, then de-duplicate.
 * Returns passages with stable IDs (P1..Pn) in reading order.
 */
export function selectPassages(
  sources: Source[],
  raw: { sourceId: string; text: string }[],
  subQuestions: string[],
  perQuestion: number,
  max: number,
): Passage[] {
  if (!raw.length) return [];
  const idx = buildIndex(raw.map((r) => r.text));
  const bySource = new Map(sources.map((s) => [s.id, s]));
  const chosen = new Map<number, number>(); // passage index -> best score
  const pick = (i: number, s: number) => chosen.set(i, Math.max(s, chosen.get(i) ?? 0));
  for (const q of subQuestions) {
    const scores = bm25(idx, q).map((s, i) => ({ i, s: s * boost(bySource.get(raw[i].sourceId)!) * factBoost(raw[i].text) }));
    scores
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, perQuestion)
      .forEach((x) => pick(x.i, x.s));
  }
  // Guarantee every primary source contributes its top passage (primary-first rule).
  const all = bm25(idx, subQuestions.join(" "));
  for (const s of sources.filter((s) => s.tier === 1)) {
    let best = -1;
    raw.forEach((r, i) => {
      if (r.sourceId === s.id && (best < 0 || all[i] > all[best])) best = i;
    });
    if (best >= 0 && all[best] > 0) pick(best, Infinity); // guaranteed, never trimmed
  }
  // If over the limit, keep the highest-scoring passages (fixed 18 Dec: this used to trim by
  // position, which silently dropped passages from later searches), then restore reading order.
  const ordered = [...chosen.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([i]) => i)
    .sort((a, b) => a - b);
  return ordered.map((i, n) => ({ id: "P" + (n + 1), sourceId: raw[i].sourceId, text: raw[i].text }));
}

/** Follow-up retrieval: rank a path's saved passages against a new question. */
export function topPassagesFor(passages: Passage[], question: string, k: number): Passage[] {
  if (!passages.length) return [];
  const idx = buildIndex(passages.map((p) => p.text));
  return bm25(idx, question)
    .map((s, i) => ({ s, i }))
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .filter((x) => x.s > 0)
    .map((x) => passages[x.i]);
}
