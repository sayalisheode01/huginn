// ---------- Hard-fact checks: plain code, free, no AI judge ----------
// must_contain: every group must match at least one of its options (case-insensitive, whole word,
// plural allowed; "$8" does not match "$80" or "$8.50"). must_not_match: regexes that must not match.
const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function hardFacts(text: string, q: { must_contain?: string[][]; must_not_match?: string[] }) {
  const groups = q.must_contain ?? [];
  const missing: string[] = [];
  let hit = 0;
  for (const g of groups) {
    const ok = g.some((opt) => new RegExp(`(?<![A-Za-z0-9])${esc(opt)}(s|es)?(?![A-Za-z0-9]|\\.\\d*[1-9])`, "i").test(text));
    if (ok) hit++;
    else missing.push(g.join(" / "));
  }
  const forbidden = (q.must_not_match ?? []).flatMap((r) => text.match(new RegExp(r, "i"))?.[0] ?? []);
  return { hit, total: groups.length, missing, forbidden };
}
