import { headers } from "next/headers";
import Link from "next/link";
import { TopBar } from "../components/TopBar";
import { costByStep, costSummary, overview, pendingDomains, recentErrors, recentRuns } from "@/lib/stats";
import { adminAllowed } from "@/lib/http";
import { DomainActions } from "./DomainActions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Huginn dashboard" };

export default async function Admin({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const sp = await searchParams;
  const h = await headers();
  if (!adminAllowed(sp.token, h.get("x-admin-token"))) return <div className="shell"><TopBar /><main className="doc gut"><h1>Not available</h1></main></div>;

  const o = overview();
  const steps = costByStep();
  const runs = recentRuns(30);
  const domains = pendingDomains();
  const c = costSummary();
  const errors = recentErrors(8);
  const usd = (n: number) => "$" + n.toFixed(n < 0.01 && n > 0 ? 5 : 4);
  const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) + "%" : "–");
  return (
    <div className="shell">
      <TopBar />
      <main className="doc gut">
        <div><p className="label">Dashboard · local only</p><h1>Cost, errors and run logs</h1></div>
        <section className="panel">
          <h2>What Huginn costs to run</h2>
          <div className="stats three">
            <div className="stat"><div className="v">{usd(c.total)}</div><div className="k">total spend, all time ({usd(c.last7)} in the last 7 days)</div></div>
            <div className="stat"><div className="v">{usd(c.avgPath)}</div><div className="k">average per successful path (Claude {usd(c.avgPathClaude)} · search {usd(c.avgPathSearch)})</div></div>
            <div className="stat"><div className="v">{c.paths}</div><div className="k">paths built · {c.cachedRuns} served from cache for free</div></div>
            <div className="stat"><div className="v">{pct(c.search, c.total)}</div><div className="k">of spend is search (Exa) · {pct(c.claude, c.total)} is Claude</div></div>
            <div className="stat"><div className="v">{c.failedRuns}</div><div className="k">failed runs · {usd(c.failedCost)} spent on them</div></div>
            <div className="stat"><div className="v">{(o.feedback.yes ?? 0)}/{(o.feedback.partly ?? 0)}/{(o.feedback.no ?? 0)}</div><div className="k">feedback yes / partly / no</div></div>
          </div>
          <div className="tablewrap"><table>
            <thead><tr><th>Spend by type of work</th><th>Runs</th><th>Cost</th></tr></thead>
            <tbody>{c.byKind.map((k) => <tr key={k.kind}><td>{({ path: "Learning paths", followup: "Follow-up questions", label: "Just happened (labeling)", eval: "Evals" } as Record<string, string>)[k.kind] ?? k.kind}</td><td className="num">{k.n}</td><td className="num">{usd(k.c)}</td></tr>)}</tbody>
          </table></div>
          {c.byDay.length > 0 && (
            <div className="tablewrap"><table>
              <thead><tr><th>Day (UTC)</th><th>Search</th><th>Claude</th><th>Total</th></tr></thead>
              <tbody>{c.byDay.map((d) => <tr key={d.day}><td className="num">{d.day}</td><td className="num">{usd(d.search)}</td><td className="num">{usd(d.claude)}</td><td className="num">{usd(d.search + d.claude)}</td></tr>)}</tbody>
            </table></div>
          )}
          <p className="note">Search cost is what Exa reports per request. Claude cost is computed from tokens at list prices (Haiku 5.5 $0.10/$0.50, Sonnet 5.5 $2/$10 per million). Claims supported so far: {o.supportedRate === null ? "–" : Math.round(o.supportedRate * 100) + "%"}.</p>
        </section>

        {errors.length > 0 && (
          <section className="panel errorbox">
            <h2>Recent errors</h2>
            <div className="tablewrap"><table>
              <thead><tr><th>When (UTC)</th><th>Kind</th><th>Question</th><th>Error</th><th>Cost</th><th></th></tr></thead>
              <tbody>{errors.map((e) => <tr key={e.id}><td className="num">{e.created_at}</td><td>{e.kind}</td><td>{e.question}</td><td className="bad">{e.error.slice(0, 140)}</td><td className="num">{usd(e.cost_usd)}</td><td><Link href={`/admin/runs/${e.id}`}>Log →</Link></td></tr>)}</tbody>
            </table></div>
          </section>
        )}

        <section className="panel">
          <h2>Cost by step</h2>
          <div className="tablewrap"><table>
            <thead><tr><th>Step</th><th>Calls</th><th>Avg cost</th><th>Avg time</th><th>Avg tokens in</th><th>Avg tokens out</th></tr></thead>
            <tbody>{steps.map((s) => <tr key={s.step}><td>{s.step}</td><td className="num">{s.n}</td><td className="num">${s.avg_cost}</td><td className="num">{s.avg_ms} ms</td><td className="num">{s.avg_in}</td><td className="num">{s.avg_out}</td></tr>)}</tbody>
          </table></div>
        </section>

        <section className="panel">
          <h2>Source review queue (human approval)</h2>
          <p className="note">Sites Huginn found that aren&apos;t on the trusted list. Approved sites count as Tier 2 from the next path on.</p>
          <div className="tablewrap"><table>
            <thead><tr><th>Domain</th><th>Seen</th><th>Example</th><th>Decision</th></tr></thead>
            <tbody>{domains.map((d) => (
              <tr key={d.domain}><td>{d.domain}</td><td className="num">{d.seen_count}</td>
                <td><a href={d.example_url} target="_blank" rel="noopener noreferrer">{d.example_title || d.example_url}</a></td>
                <td><DomainActions domain={d.domain} status={d.status} /></td></tr>
            ))}</tbody>
          </table></div>
          {!domains.length && <p className="note">Nothing to review yet.</p>}
        </section>

        <section className="panel">
          <h2>Recent runs</h2>
          <p className="note">Click a time to see that run&apos;s full log: every step, what it found, what it cost.</p>
          <div className="tablewrap"><table>
            <thead><tr><th>When (UTC)</th><th>Kind</th><th>Question</th><th>Model</th><th>Status</th><th>Cost</th><th>Time</th><th>Tokens in/out</th></tr></thead>
            <tbody>{runs.map((r) => (
              <tr key={r.id}><td className="num"><Link href={`/admin/runs/${r.id}`}>{r.created_at}</Link></td><td>{r.kind}</td><td>{r.question}</td><td>{r.model}</td>
                <td>{r.status}{r.error ? ` · ${r.error.slice(0, 80)}` : ""}</td><td className="num">${r.cost_usd}</td><td className="num">{(r.ms / 1000).toFixed(1)}s</td><td className="num">{r.input_tokens}/{r.output_tokens}</td></tr>
            ))}</tbody>
          </table></div>
        </section>
      </main>
    </div>
  );
}
