import { TopBar } from "../components/TopBar";
import { overview, latestEval } from "@/lib/stats";
import { SOURCE_RULES } from "@/lib/sources";
import { config } from "@/lib/config";

export const dynamic = "force-dynamic";
export const metadata = { title: "How Huginn works" };

type EvalRow = { model: string; questions: number; supportRate: number; coverage: number; primaryShare: number; avgCost: number; avgSeconds: number; avgRemoved: number; clarity?: number };
type EvalFile = { ranAt: string; rows: EvalRow[]; baseline?: { coverage: number; avgCost: number } | null };

const pct = (v: number | null | undefined) => (v === null || v === undefined ? "–" : `${Math.round(v * 100)}%`);

export default function HowItWorks() {
  let o: ReturnType<typeof overview> | null = null;
  try { o = overview(); } catch { o = null; }
  const ev = latestEval() as EvalFile | null;
  const t1 = SOURCE_RULES.filter((r) => r.tier === 1).map((r) => r.domain);
  const t2 = SOURCE_RULES.filter((r) => r.tier === 2).map((r) => r.domain);
  return (
    <div className="shell">
      <TopBar />
      <main className="doc gut">
        <div>
          <p className="label">How it works</p>
          <h1>From a question to a cited path in under a minute</h1>
        </div>
        <p>Huginn is a portfolio project by a product manager, built with Claude. It answers one job: <em>something just happened in AI, and I need to get up to speed fast.</em> Every design choice below trades off quality, cost and speed, and the numbers come from real logs.</p>

        <section className="panel">
          <h2>The pipeline</h2>
          <div className="flow">
            <div><b>1 · Plan</b>Claude splits the question into 3–5 sub-questions in learning order.</div>
            <div><b>2 · Retrieve</b>Exa search over company sources first, then trusted outlets. Unknown sites are excluded.</div>
            <div><b>3 · Rank</b>Pages are split into ~700-character passages and ranked with BM25, boosting primary and recent sources.</div>
            <div><b>4 · Write</b>Claude writes 5–7 cards as structured JSON, citing a passage for every claim.</div>
            <div><b>5 · Check</b>Code rejects missing citations and any number that doesn&apos;t appear in the cited passage.</div>
            <div><b>6 · Verify</b>A second Claude call fact-checks each claim against its passage. Unsupported claims are removed.</div>
          </div>
          <p className="note">This is retrieval-augmented generation (RAG): the model writes only from retrieved text, so it can cover events after its training cutoff and every claim can be traced.</p>
        </section>

        <section className="panel">
          <h2>Live numbers from the logs</h2>
          {o && o.paths > 0 ? (
            <div className="stats three">
              <div className="stat"><div className="v">{o.paths}</div><div className="k">paths built</div></div>
              <div className="stat"><div className="v">${o.avgCost.toFixed(4)}</div><div className="k">average cost per path</div></div>
              <div className="stat"><div className="v">{o.avgSeconds.toFixed(0)}s</div><div className="k">average time per path</div></div>
              <div className="stat"><div className="v">{pct(o.supportedRate)}</div><div className="k">claims fully supported before pruning</div></div>
              <div className="stat"><div className="v">{pct(o.removedRate)}</div><div className="k">claims removed as unsupported</div></div>
              <div className="stat"><div className="v">{pct(o.primaryShare)}</div><div className="k">sources from the companies themselves</div></div>
            </div>
          ) : <p className="note">No paths built yet. Numbers appear here after the first runs.</p>}
        </section>

        <section className="panel">
          <h2>Evals: which model writes better paths?</h2>
          {ev?.rows?.length ? (
            <>
              <div className="tablewrap"><table>
                <thead><tr><th>Writer model</th><th>Questions</th><th>Claims supported</th><th>Key points covered</th><th>Clarity (1–5)</th><th>Primary sources</th><th>Removed per path</th><th>Cost per path</th><th>Time</th></tr></thead>
                <tbody>{ev.rows.map((r) => (
                  <tr key={r.model}><td>{r.model}</td><td className="num">{r.questions}</td><td className="num">{pct(r.supportRate)}</td><td className="num">{pct(r.coverage)}</td><td className="num">{r.clarity?.toFixed(1) ?? "–"}</td><td className="num">{pct(r.primaryShare)}</td><td className="num">{r.avgRemoved.toFixed(1)}</td><td className="num">${r.avgCost.toFixed(4)}</td><td className="num">{r.avgSeconds.toFixed(0)}s</td></tr>
                ))}</tbody>
              </table></div>
              {ev.baseline && <p className="note">Baseline, Claude with Anthropic&apos;s built-in web search (one call, no Huginn pipeline): key points covered {pct(ev.baseline.coverage)}, ${ev.baseline.avgCost.toFixed(4)} per answer.</p>}
              <p className="note">Run {new Date(ev.ranAt).toLocaleDateString()}. Golden set of hand-checked questions with required key points; claims judged by an LLM against their cited passages; clarity judged for a reader who doesn&apos;t know AI jargon.</p>
            </>
          ) : <p className="note">Eval results appear here after running <code>npm run eval</code>.</p>}
        </section>

        <section className="panel">
          <h2>Which sources count</h2>
          <p><b>Primary (Tier 1):</b> {t1.join(", ")}.</p>
          <p><b>Trusted coverage and independent evaluators (Tier 2):</b> {t2.join(", ")}.</p>
          <p className="note">New sites Huginn comes across go into a review queue. They only count after a human approves them. When sources disagree, Huginn shows both; for facts a company controls (prices, dates), the company&apos;s own source wins.</p>
        </section>

        <section className="panel">
          <h2>Use it from Claude (MCP)</h2>
          <p>Huginn also runs as an MCP server, so Claude Desktop or Claude Code can call it as a tool: <code>catch_me_up</code>, <code>just_happened</code> and <code>ask_followup</code>.</p>
        </section>

        <section className="panel">
          <h2>Limits and privacy</h2>
          <ul>
            <li>Model: {config.writerModel()} writes the cards; fact-checking is {config.verify ? "on" : "off"}.</li>
            <li>{config.perVisitorDailyPaths} new paths per visitor per day. Paths are cached for {config.cacheHours} hours.</li>
            <li>Questions are logged with an anonymous visitor ID to measure quality. No names, emails or accounts.</li>
            <li>Huginn can still be wrong. Every claim links to its source so you can check.</li>
          </ul>
        </section>
      </main>
    </div>
  );
}
