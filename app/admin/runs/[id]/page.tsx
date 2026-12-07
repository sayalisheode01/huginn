import { headers } from "next/headers";
import Link from "next/link";
import { TopBar } from "../../../components/TopBar";
import { runTrace, type TraceStep } from "@/lib/stats";
import { adminAllowed } from "@/lib/http";

export const dynamic = "force-dynamic";
export const metadata = { title: "Huginn run log" };

const LABEL: Record<string, string> = {
  plan: "Plan", search: "Search", rank: "Rank passages", write: "Write cards", check: "Code checks",
  verify: "Fact-check", answer: "Answer follow-up", label: "Label topics", judge_coverage: "Eval: coverage judge",
};
const usd = (n: number) => "$" + n.toFixed(n < 0.01 ? 5 : 4);
const secs = (ms: number) => (ms / 1000).toFixed(1) + "s";

type Verdict = { claim_id: string; verdict: string; reason: string };

function StepBody({ s, all }: { s: TraceStep; all: TraceStep[] }) {
  const d = (s.detail ?? {}) as Record<string, unknown>;
  if (s.step === "plan") {
    const p = all.find((x) => x.step === "plan_detail")?.detail as { topic?: string; is_recent_news?: boolean; sub_questions?: { question: string; search_query: string }[] } | undefined;
    if (!p) return null;
    return (
      <>
        <p className="note">Topic: <b>{p.topic}</b> · {p.is_recent_news ? "recent news, searched within the time window" : "not news, searched without a date limit"}</p>
        <ol className="tlist">{p.sub_questions?.map((q, i) => <li key={i}>{q.question}<br /><span className="note">search: “{q.search_query}”</span></li>)}</ol>
      </>
    );
  }
  if (s.step === "search") {
    const q = (d.queries as string[]) ?? [];
    const disc = (d.discoveryNew as string[]) ?? [];
    return (
      <>
        <p className="note">{String(d.results ?? "?")} results → <b>{String(d.sources ?? "?")} trusted sources</b> ({String(d.tier1 ?? "?")} from the companies themselves) · {String(d.excluded ?? 0)} excluded as untrusted</p>
        <ol className="tlist">{q.map((x, i) => <li key={i}>{x}{i === 0 ? <span className="note"> (company sources only)</span> : null}</li>)}</ol>
        {disc.length > 0 && <p className="note">New sites sent to the review queue: {[...new Set(disc)].join(", ")}</p>}
        {d.new !== undefined && <p className="note">New announcements found: {String(d.new)}</p>}
      </>
    );
  }
  if (s.step === "rank")
    return <p className="note">{String(d.candidates)} passages → <b>{String(d.selected)} picked</b> from {String(d.sources)} sources (BM25, company and recent sources boosted)</p>;
  if (s.step === "write" || s.step === "answer" || s.step === "label" || s.step === "judge_coverage") {
    const cut = d.stop_reason === "max_tokens";
    return (
      <>
        <p className="note">Stop reason: <b className={cut ? "bad" : ""}>{String(d.stop_reason ?? "?")}</b>{cut ? " (output was cut off at the token limit)" : ""}</p>
        {cut && d.partial_start ? (
          <details><summary>What was written before the cut-off ({String(d.chars)} characters)</summary>
            <pre className="code">{String(d.partial_start)}{"\n…\n"}{String(d.partial_end)}</pre></details>
        ) : null}
      </>
    );
  }
  if (s.step === "check") {
    const issues = (d.issues as { where: string; issue: string; detail?: string }[]) ?? [];
    return (
      <>
        <p className="note">{String(d.claims)} claims checked · <b>{issues.length} issues</b></p>
        {issues.length > 0 && (
          <div className="tablewrap"><table><thead><tr><th>Where</th><th>Issue</th><th>Detail</th></tr></thead>
            <tbody>{issues.map((x, i) => <tr key={i}><td>{x.where}</td><td>{x.issue.replace(/_/g, " ")}</td><td>{x.detail ?? ""}</td></tr>)}</tbody></table></div>
        )}
      </>
    );
  }
  if (s.step === "verify") {
    const v = all.find((x) => x.step === "verify_detail")?.detail as { verdicts?: Verdict[]; precheckFailed?: string[] } | undefined;
    if (!v) return null;
    const count = (k: string) => (v.verdicts ?? []).filter((x) => x.verdict === k).length;
    return (
      <>
        <p className="note"><b>{count("supported")} supported</b> · {count("partial")} partly · <span className="bad">{count("unsupported") + (v.precheckFailed?.length ?? 0)} removed</span></p>
        <details><summary>Every verdict</summary>
          <div className="tablewrap"><table><thead><tr><th>Claim</th><th>Verdict</th><th>Reason</th></tr></thead>
            <tbody>
              {(v.verdicts ?? []).map((x) => <tr key={x.claim_id}><td>{x.claim_id}</td><td className={x.verdict === "unsupported" ? "bad" : ""}>{x.verdict}</td><td>{x.reason}</td></tr>)}
              {(v.precheckFailed ?? []).map((id) => <tr key={id}><td>{id}</td><td className="bad">removed</td><td>No valid citation (caught by code checks)</td></tr>)}
            </tbody></table></div>
        </details>
      </>
    );
  }
  return s.detail ? <details><summary>Details</summary><pre className="code">{JSON.stringify(s.detail, null, 2)}</pre></details> : null;
}

export default async function RunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ token?: string }> }) {
  const [{ id }, sp, h] = await Promise.all([params, searchParams, headers()]);
  if (!adminAllowed(sp.token, h.get("x-admin-token"))) return <div className="shell"><TopBar /><main className="doc gut"><h1>Not available</h1></main></div>;
  const t = runTrace(id);
  if (!t) return <div className="shell"><TopBar /><main className="doc gut"><h1>Run not found</h1><Link href="/admin">← Dashboard</Link></main></div>;
  const { run, steps, feedback, followups } = t;
  const shown = steps.filter((s) => !s.step.endsWith("_detail"));
  const claude = steps.filter((s) => s.model?.startsWith("claude")).reduce((a, s) => a + s.cost_usd, 0);
  const search = steps.filter((s) => s.step === "search").reduce((a, s) => a + s.cost_usd, 0);
  const expected = run.kind === "path" ? ["plan", "search", "rank", "write", "check", "verify"] : [];
  const notReached = run.status === "error" ? expected.filter((e) => !steps.some((s) => s.step === e)) : [];

  return (
    <div className="shell">
      <TopBar />
      <main className="doc gut">
        <div>
          <p className="label"><Link href="/admin">← Dashboard</Link> · Run log · {run.kind}</p>
          <h1 style={{ fontSize: 28 }}>{run.question ?? run.kind}</h1>
        </div>
        <section className="stats three">
          <div className="stat"><div className="v"><span className={`pill ${run.status}`}>{run.status}</span></div><div className="k">status</div></div>
          <div className="stat"><div className="v">{usd(run.cost_usd)}</div><div className="k">total · Claude {usd(claude)} · search {usd(search)}</div></div>
          <div className="stat"><div className="v">{secs(run.ms)}</div><div className="k">{run.input_tokens.toLocaleString()} tokens in · {run.output_tokens.toLocaleString()} out</div></div>
        </section>
        <p className="note">Started {run.created_at} UTC · writer model {run.model ?? "–"} · run ID {run.id}
          {run.path_id ? <> · <Link href={`/?path=${run.path_id}`}>Open the path</Link></> : null}</p>

        <ol className="trace">
          {shown.map((s) => (
            <li key={s.id} className="panel">
              <div className="trace-head">
                <strong>{LABEL[s.step] ?? s.step}</strong>
                <span className="spacer" />
                <span className="meta">
                  {s.model && <span>{s.model}</span>}
                  {s.input_tokens + s.output_tokens > 0 && <span>{s.input_tokens.toLocaleString()} in / {s.output_tokens.toLocaleString()} out</span>}
                  <span>{usd(s.cost_usd)}</span><span>{secs(s.ms)}</span>
                </span>
              </div>
              <StepBody s={s} all={steps} />
            </li>
          ))}
          {run.status === "error" && (
            <li className="panel errorbox">
              <div className="trace-head"><strong>Stopped with an error</strong></div>
              <p>{run.error}</p>
              {notReached.length > 0 && <p className="note">Steps not reached: {notReached.map((s) => LABEL[s] ?? s).join(" → ")}</p>}
            </li>
          )}
          {run.status === "cached" && <li className="panel"><p className="note">Served from cache: no new search or model calls.</p></li>}
        </ol>

        {(followups.length > 0 || feedback.length > 0) && (
          <section className="panel">
            <h2>After the path was built</h2>
            {followups.map((f) => <p key={f.id} className="note"><Link href={`/admin/runs/${f.id}`}>Follow-up</Link>: “{f.question}” · {f.status} · {usd(f.cost_usd)}</p>)}
            {feedback.map((f, i) => <p key={i} className="note">Feedback: <b>{f.rating}</b> · {f.created_at}</p>)}
          </section>
        )}
      </main>
    </div>
  );
}
