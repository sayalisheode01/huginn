import { headers } from "next/headers";
import { TopBar } from "../components/TopBar";
import { costByStep, overview, pendingDomains, recentRuns } from "@/lib/stats";
import { DomainActions } from "./DomainActions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Huginn dashboard" };

export default async function Admin({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = process.env.HUGINN_ADMIN_TOKEN;
  const sp = await searchParams;
  const h = await headers();
  const allowed = token ? sp.token === token || h.get("x-admin-token") === token : process.env.NODE_ENV !== "production";
  if (!allowed) return <div className="shell"><TopBar /><main className="doc gut"><h1>Not available</h1></main></div>;

  const o = overview();
  const steps = costByStep();
  const runs = recentRuns(30);
  const domains = pendingDomains();
  return (
    <div className="shell">
      <TopBar />
      <main className="doc gut">
        <div><p className="label">Dashboard · local only</p><h1>Quality, cost and sources</h1></div>
        <section className="stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
          <div className="stat"><div className="v">{o.paths}</div><div className="k">paths built</div></div>
          <div className="stat"><div className="v">${o.totalSpend.toFixed(3)}</div><div className="k">total API spend logged</div></div>
          <div className="stat"><div className="v">${o.avgCost.toFixed(4)}</div><div className="k">avg cost per path</div></div>
          <div className="stat"><div className="v">{o.supportedRate === null ? "–" : Math.round(o.supportedRate * 100) + "%"}</div><div className="k">claims supported</div></div>
          <div className="stat"><div className="v">{(o.feedback.yes ?? 0)}/{(o.feedback.partly ?? 0)}/{(o.feedback.no ?? 0)}</div><div className="k">feedback yes / partly / no</div></div>
        </section>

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
          <div className="tablewrap"><table>
            <thead><tr><th>When (UTC)</th><th>Kind</th><th>Question</th><th>Model</th><th>Status</th><th>Cost</th><th>Time</th><th>Tokens in/out</th></tr></thead>
            <tbody>{runs.map((r) => (
              <tr key={r.id}><td className="num">{r.created_at}</td><td>{r.kind}</td><td>{r.question}</td><td>{r.model}</td>
                <td>{r.status}{r.error ? ` · ${r.error.slice(0, 80)}` : ""}</td><td className="num">${r.cost_usd}</td><td className="num">{(r.ms / 1000).toFixed(1)}s</td><td className="num">{r.input_tokens}/{r.output_tokens}</td></tr>
            ))}</tbody>
          </table></div>
        </section>
      </main>
    </div>
  );
}
