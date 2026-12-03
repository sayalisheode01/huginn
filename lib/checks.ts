// Deterministic checks that run on every generated path before anyone sees it.
// They're cheap, fast and don't depend on another model call.
import type { Card, Passage, Point } from "./types";

/** Numbers worth checking: decimals, percentages, money, and anything >= 11 (years, counts, scores). */
export function significantNumbers(text: string): string[] {
  const out = new Set<string>();
  const re = /\$?\d[\d,]*(?:\.\d+)?%?/g;
  for (const m of text.match(re) ?? []) {
    const raw = m.replace(/,/g, "");
    const n = parseFloat(raw.replace(/[$%]/g, ""));
    const notable = raw.includes(".") || raw.includes("%") || raw.includes("$") || n >= 11;
    if (notable) out.add(raw.replace(/[$%]/g, "").replace(/\.0+$/, ""));
  }
  return [...out];
}

function normalizeForNumbers(s: string) {
  return s.replace(/,/g, "");
}

export interface CheckIssue {
  where: string; // e.g. "card 2 point 1"
  issue: "no_citation" | "unknown_passage" | "number_not_in_source";
  detail?: string;
}

/**
 * Returns issues for one claim. Unknown passage IDs are removed from the claim in place.
 */
export function checkClaim(
  text: string,
  ids: string[],
  synthesis: boolean,
  passages: Map<string, Passage>,
): { ids: string[]; issues: CheckIssue["issue"][]; detail: string[] } {
  const issues: CheckIssue["issue"][] = [];
  const detail: string[] = [];
  const known = ids.filter((id) => passages.has(id));
  if (known.length < ids.length) {
    issues.push("unknown_passage");
    detail.push("unknown: " + ids.filter((id) => !passages.has(id)).join(","));
  }
  if (!known.length && !synthesis) issues.push("no_citation");
  if (known.length) {
    const cited = normalizeForNumbers(known.map((id) => passages.get(id)!.text).join(" "));
    const missing = significantNumbers(text).filter((n) => !cited.includes(n));
    if (missing.length) {
      issues.push("number_not_in_source");
      detail.push("missing numbers: " + missing.join(","));
    }
  }
  return { ids: known, issues, detail };
}

export interface CheckSummary {
  claims: number;
  issues: CheckIssue[];
}

/** Runs checks on all cards, mutating ID lists and attaching issues to points. */
export function checkCards(cards: Card[], passageList: Passage[]): CheckSummary {
  const passages = new Map(passageList.map((p) => [p.id, p]));
  const issues: CheckIssue[] = [];
  let claims = 0;
  cards.forEach((card, ci) => {
    claims++;
    const lede = checkClaim(card.lede, card.lede_passage_ids, false, passages);
    card.lede_passage_ids = lede.ids;
    lede.issues.forEach((issue, k) => issues.push({ where: `card ${ci + 1} lede`, issue, detail: lede.detail[k] }));
    card.points.forEach((p: Point, pi) => {
      claims++;
      // Interpretation is only allowed on the "why it matters" card.
      const synthesis = p.synthesis && card.kind === "why_it_matters";
      p.synthesis = synthesis;
      const r = checkClaim(p.text, p.passage_ids, synthesis, passages);
      p.passage_ids = r.ids;
      p.issues = r.issues;
      r.issues.forEach((issue, k) => issues.push({ where: `card ${ci + 1} point ${pi + 1}`, issue, detail: r.detail[k] }));
    });
  });
  return { claims, issues };
}
