"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TopBar } from "./TopBar";
import type { Card, FollowupAnswer, LearningPath, Point, ProgressEvent, Source } from "@/lib/types";

// ---------- Types & local storage helpers ----------
type Level = "new" | "mid" | "tech";
interface Topic {
  url: string; title: string; company: string; kind: string; importance: number;
  tier: number; published: string | null; question: string; path_id: string | null;
}
interface Prefs { co: string[]; ty: string[]; src: "primary" | "mixed"; win: number; lvl: Level }
interface Recent { id: string; title: string; card: number; total: number; ts: number }

const DEFAULT_PREFS: Prefs = { co: ["Anthropic", "OpenAI", "Google", "Open models"], ty: ["Models", "Products", "Safety"], src: "mixed", win: 30, lvl: "new" };
const read = <T,>(k: string, fallback: T): T => {
  try { const v = localStorage.getItem(k); return v ? { ...fallback, ...JSON.parse(v) } : fallback; } catch { return fallback; }
};
const readList = <T,>(k: string): T[] => {
  try { return JSON.parse(localStorage.getItem(k) ?? "[]") as T[]; } catch { return []; }
};
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } };

const STEP_LABELS: [string, string][] = [
  ["plan", "Planning"],
  ["search", "Searching trusted sources"],
  ["rank", "Picking the relevant passages"],
  ["write", "Writing the cards"],
  ["check", "Checking citations and numbers"],
  ["verify", "Fact-checking claims"],
];
const KIND_LABEL: Record<string, string> = { Models: "model release", Products: "product", Safety: "safety", Media: "media", Other: "update" };
const IMPORTANCE: Record<number, string> = { 1: "Minor", 2: "Notable", 3: "Major" };

function ago(iso: string | null) {
  if (!iso) return "";
  const d = Math.round((Date.now() - Date.parse(iso)) / 864e5);
  return d <= 0 ? "today" : d === 1 ? "1d ago" : `${d}d ago`;
}

function useIsLocal() {
  const [local, setLocal] = useState(false);
  useEffect(() => setLocal(["localhost", "127.0.0.1"].includes(window.location.hostname)), []);
  return local;
}

// ---------- Main ----------
export default function HuginnApp() {
  const [view, setView] = useState<"home" | "settings" | "loading" | "path">("home");
  const [status, setStatus] = useState<{ anthropic: boolean; exa: boolean } | null>(null);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [question, setQuestion] = useState("");
  const [steps, setSteps] = useState<Record<string, string>>({});
  const [activeStep, setActiveStep] = useState<string>("");
  const [path, setPath] = useState<LearningPath | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorRun, setErrorRun] = useState<string | null>(null);

  useEffect(() => {
    setPrefs(read("huginn-prefs", DEFAULT_PREFS));
    setRecent(readList<Recent>("huginn-recent"));
    fetch("/api/status").then((r) => r.json()).then(setStatus).catch(() => {});
    fetch("/api/just-happened").then((r) => r.json()).then((d) => setTopics(d.topics ?? [])).catch(() => {});
    const id = new URLSearchParams(window.location.search).get("path");
    if (id) openPath(id);
    const onPop = () => {
      const pid = new URLSearchParams(window.location.search).get("path");
      if (pid) openPath(pid); else { setView("home"); setPath(null); }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const goHome = () => {
    setView("home"); setPath(null); setError(null);
    history.pushState(null, "", "/");
    setRecent(readList<Recent>("huginn-recent"));
  };

  async function openPath(id: string) {
    const r = await fetch(`/api/path?id=${encodeURIComponent(id)}`);
    if (!r.ok) { setError("That path couldn't be found."); setView("home"); return; }
    const p = (await r.json()) as LearningPath;
    setPath(p); setView("path");
  }

  function remember(p: LearningPath, card: number) {
    const list = readList<Recent>("huginn-recent").filter((x) => x.id !== p.id);
    const prev = readList<Recent>("huginn-recent").find((x) => x.id === p.id);
    list.unshift({ id: p.id, title: p.title, card: Math.max(card, prev?.card ?? 0), total: p.cards.length + 1, ts: Date.now() });
    write("huginn-recent", list.slice(0, 10));
  }

  async function ask(q: string, topicUrl?: string) {
    const text = q.trim();
    if (text.length < 5) { setError("Type a question of at least a few words."); return; }
    setError(null); setErrorRun(null); setSteps({}); setActiveStep("plan"); setQuestion(text); setView("loading");
    try {
      const res = await fetch("/api/path", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: text, level: prefs.lvl, topicUrl }),
      });
      if (!res.ok || !res.body) {
        const d = await res.json().catch(() => ({ error: "Something went wrong." }));
        throw new Error(d.error);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const e = JSON.parse(line) as ProgressEvent;
          if (e.type === "step") { setActiveStep(e.step); setSteps((s) => ({ ...s, [e.step]: e.detail ?? "" })); }
          if (e.type === "error") { setErrorRun(e.runId ?? null); throw new Error(e.message); }
          if (e.type === "done") {
            setPath(e.path); setView("path"); setQuestion(""); // clear the box; keep it on errors so people can retry
            history.pushState(null, "", `/?path=${e.path.id}`);
            remember(e.path, 0);
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setView("home");
    }
  }

  const savePrefs = (p: Prefs) => { setPrefs(p); write("huginn-prefs", p); };

  return (
    <div className="shell">
      <TopBar onHome={goHome} />
      {view === "home" && (
        <Home
          status={status} error={error} errorRun={errorRun} question={question} setQuestion={setQuestion} onAsk={ask}
          topics={topics} prefs={prefs} onCustomize={() => setView("settings")}
          recent={recent} onOpenRecent={(id) => { history.pushState(null, "", `/?path=${id}`); openPath(id); }}
          onClearRecent={() => { write("huginn-recent", []); setRecent([]); }}
        />
      )}
      {view === "settings" && <Settings prefs={prefs} onChange={savePrefs} onDone={() => setView("home")} />}
      {view === "loading" && <Loading question={question} steps={steps} active={activeStep} />}
      {view === "path" && path && (
        <Reader key={path.id} path={path} level={prefs.lvl} onCard={(i) => remember(path, i)} onAsk={ask} />
      )}
    </div>
  );
}

// ---------- Home ----------
function Home(props: {
  status: { anthropic: boolean; exa: boolean } | null; error: string | null; errorRun: string | null;
  question: string; setQuestion: (s: string) => void; onAsk: (q: string, topicUrl?: string) => void;
  topics: Topic[]; prefs: Prefs; onCustomize: () => void;
  recent: Recent[]; onOpenRecent: (id: string) => void; onClearRecent: () => void;
}) {
  const { prefs } = props;
  const ranked = useMemo(() => {
    const now = Date.now();
    return props.topics
      .map((t) => {
        const days = t.published ? (now - Date.parse(t.published)) / 864e5 : prefs.win;
        const score = t.importance * 10 + Math.max(0, ((prefs.win - days) / prefs.win) * 10) + (t.tier === 1 ? 5 : 0);
        return { t, days, score };
      })
      .filter((x) => prefs.co.includes(x.t.company) && prefs.ty.includes(x.t.kind) && x.days <= prefs.win && (prefs.src === "mixed" || x.t.tier === 1))
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
  }, [props.topics, prefs]);
  const missing = props.status && (!props.status.anthropic || !props.status.exa);
  const local = useIsLocal();

  return (
    <main className="home gut">
      <div className="col">
        <div>
          <h1>What do you want to get up to speed on?</h1>
          <p className="sub">Ask about something that just happened in AI. Huginn reads trusted sources and builds a short path where every claim links to its source.</p>
          {missing && (
            <div className="banner" role="status">
              Setup needed: add {!props.status!.anthropic && <code>ANTHROPIC_API_KEY</code>}{!props.status!.anthropic && !props.status!.exa && " and "}
              {!props.status!.exa && <code>EXA_API_KEY</code>} to <code>.env.local</code>, then restart Huginn.
            </div>
          )}
        </div>
        <form className="ask" onSubmit={(e) => { e.preventDefault(); props.onAsk(props.question); }}>
          <label htmlFor="q" className="label">Your question</label>
          <textarea
            id="q" rows={2} value={props.question} maxLength={400}
            placeholder="e.g. What did Anthropic just release, and how does it compare with OpenAI's latest model?"
            onChange={(e) => props.setQuestion(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); props.onAsk(props.question); } }}
          />
          <div className="row">
            <span className="note">About 30–60 seconds. Don&apos;t include personal or confidential details.</span>
            <span className="spacer" />
            <button className="btn main" type="submit">Catch me up</button>
          </div>
        </form>
        {props.error && (
          <div className="error" role="alert">
            {props.error}
            {local && props.errorRun && <> <a href={`/admin/runs/${props.errorRun}`}>See the run log →</a></>}
          </div>
        )}

        <section className="col" style={{ gap: 10 }} aria-labelledby="jh">
          <div className="section-head">
            <p className="label" id="jh">Just happened · for you</p>
            <span className="spacer" />
            <button className="btn ghost" type="button" onClick={props.onCustomize}>Customize</button>
          </div>
          <div className="topics">
            {ranked.map(({ t }) => (
              <button key={t.url} className="topic" type="button" onClick={() => { props.setQuestion(t.question); props.onAsk(t.question, t.url); }}>
                <span className="tt"><span>{t.title}</span><span className="when">{ago(t.published)}</span></span>
                <span className="why">
                  {t.company} · {IMPORTANCE[t.importance]} {KIND_LABEL[t.kind] ?? "update"} · <b>company source</b>
                  {t.path_id ? " · ready" : ""}
                </span>
              </button>
            ))}
            {!ranked.length && (
              <p className="note">
                {props.topics.length
                  ? "Nothing matches your settings. Try a longer time window or more companies."
                  : "No topics yet. Run npm run just-happened to fetch recent announcements."}
              </p>
            )}
          </div>
        </section>

        {props.recent.length > 0 && (
          <section className="col" style={{ gap: 10 }} aria-labelledby="rc">
            <div className="section-head">
              <p className="label" id="rc">Recent</p>
              <span className="spacer" />
              <button className="btn ghost" type="button" onClick={props.onClearRecent}>Clear history</button>
            </div>
            <div className="topics">
              {props.recent.map((r) => (
                <button key={r.id} className="topic" type="button" onClick={() => props.onOpenRecent(r.id)}>
                  <span className="tt"><span>{r.title}</span><span className="when">{ago(new Date(r.ts).toISOString())}</span></span>
                  <span className="why">{r.card + 1 >= r.total ? "Finished · open again" : `Stopped at card ${r.card + 1} of ${r.total} · resume`}</span>
                </button>
              ))}
            </div>
            <p className="note">Saved in this browser only.</p>
          </section>
        )}
      </div>

      <aside className="side" aria-labelledby="hw">
        <h2 id="hw">How Huginn answers</h2>
        <ol className="steps">
          <li><span><b>Plans</b>Splits your question into 3–5 parts a learner needs.</span></li>
          <li><span><b>Retrieves</b>Searches company announcements and docs first, plus a short list of trusted outlets.</span></li>
          <li><span><b>Writes</b>Claude writes cards using only those passages, citing one for every claim.</span></li>
          <li><span><b>Checks</b>Code checks every citation and number; a second pass fact-checks each claim and removes what isn&apos;t supported.</span></li>
        </ol>
        <a className="btn" href="/how-it-works" style={{ textAlign: "center", textDecoration: "none" }}>See the details and eval results</a>
      </aside>
    </main>
  );
}

// ---------- Settings ----------
function Settings({ prefs, onChange, onDone }: { prefs: Prefs; onChange: (p: Prefs) => void; onDone: () => void }) {
  const toggle = (key: "co" | "ty", v: string) =>
    onChange({ ...prefs, [key]: prefs[key].includes(v) ? prefs[key].filter((x) => x !== v) : [...prefs[key], v] });
  const Opt = (p: { name: string; type: "checkbox" | "radio"; checked: boolean; onChange: () => void; label: string }) => (
    <label className="opt"><input type={p.type} name={p.name} checked={p.checked} onChange={p.onChange} /><span>{p.label}</span></label>
  );
  return (
    <main className="settings gut">
      <div className="section-head"><button className="btn ghost" type="button" onClick={onDone}>← Back</button><span className="spacer" /><span className="badge">Saved in this browser</span></div>
      <h1>Personalize Huginn</h1>
      <fieldset><legend className="label">Companies to follow</legend><div className="opts">
        {["Anthropic", "OpenAI", "Google", "Open models"].map((c) => <Opt key={c} name="co" type="checkbox" checked={prefs.co.includes(c)} onChange={() => toggle("co", c)} label={c} />)}
      </div></fieldset>
      <fieldset><legend className="label">Kinds of news</legend><div className="opts">
        {[["Models", "Model releases"], ["Products", "Products & features"], ["Safety", "Safety & policy"], ["Media", "Images & media"]].map(([v, l]) =>
          <Opt key={v} name="ty" type="checkbox" checked={prefs.ty.includes(v)} onChange={() => toggle("ty", v)} label={l} />)}
      </div></fieldset>
      <fieldset><legend className="label">Sources for topics</legend><div className="opts">
        <Opt name="src" type="radio" checked={prefs.src === "primary"} onChange={() => onChange({ ...prefs, src: "primary" })} label="Company sources only" />
        <Opt name="src" type="radio" checked={prefs.src === "mixed"} onChange={() => onChange({ ...prefs, src: "mixed" })} label="Plus trusted coverage" />
      </div></fieldset>
      <fieldset><legend className="label">How far back</legend><div className="opts">
        {[7, 30, 60].map((d) => <Opt key={d} name="win" type="radio" checked={prefs.win === d} onChange={() => onChange({ ...prefs, win: d })} label={`${d} days`} />)}
      </div></fieldset>
      <fieldset><legend className="label">Your level</legend><div className="opts">
        {([["new", "Plain language (default)"], ["mid", "Some AI background"], ["tech", "Technical"]] as [Level, string][]).map(([v, l]) =>
          <Opt key={v} name="lvl" type="radio" checked={prefs.lvl === v} onChange={() => onChange({ ...prefs, lvl: v })} label={l} />)}
      </div><p className="note">Plain language explains every AI term. Changes how new paths are written.</p></fieldset>
      <div className="panel">
        <strong>How topics are ranked</strong>
        <ol style={{ margin: 0, paddingLeft: 18 }}>
          <li>Filtered by your settings above.</li>
          <li>Importance: Claude labels each announcement major, notable or minor.</li>
          <li>Freshness: newer ranks higher within your time window.</li>
          <li>Source: company announcements rank above coverage.</li>
        </ol>
      </div>
      <div><button className="btn main" type="button" onClick={onDone}>Show my topics</button></div>
    </main>
  );
}

// ---------- Loading ----------
function Loading({ question, steps, active }: { question: string; steps: Record<string, string>; active: string }) {
  const order = STEP_LABELS.map(([k]) => k);
  const activeIdx = order.indexOf(active);
  return (
    <main className="loading gut" aria-live="polite">
      <p className="label">Building your path</p>
      <h1>{question}</h1>
      <ol className="progress-list">
        {STEP_LABELS.map(([k, label], i) => {
          const cls = i < activeIdx ? "done" : i === activeIdx ? "active" : "";
          return (
            <li key={k} className={cls}>
              <span className="dot" aria-hidden="true" />
              <span><strong>{label}</strong>{steps[k] && <span className="d"><br />{steps[k]}</span>}</span>
            </li>
          );
        })}
      </ol>
      <p className="note">Every step is logged with its cost and time. See the dashboard after.</p>
    </main>
  );
}

// ---------- Reader ----------
function Reader({ path, level, onCard, onAsk }: { path: LearningPath; level: Level; onCard: (i: number) => void; onAsk: (q: string) => void }) {
  const [cur, setCur] = useState(0);
  const [sel, setSel] = useState<string | null>(null); // selected passage id
  const [sheet, setSheet] = useState(false);
  const [answer, setAnswer] = useState<{ card: number; q: string; loading: boolean; data?: FollowupAnswer; error?: string } | null>(null);
  const [input, setInput] = useState("");
  const [fb, setFb] = useState<string | null>(null);
  const refs = useRef<(HTMLElement | null)[]>([]);
  const local = useIsLocal();
  const answerRef = useRef<HTMLElement | null>(null);
  useEffect(() => { if (answer) answerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [answer]);
  const total = path.cards.length + 1;

  const srcIndex = useMemo(() => new Map(path.sources.map((s, i) => [s.id, i + 1])), [path]);
  const srcById = useMemo(() => new Map(path.sources.map((s) => [s.id, s])), [path]);
  const passById = useMemo(() => new Map(path.passages.map((p) => [p.id, p])), [path]);

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) {
          const i = Number((e.target as HTMLElement).dataset.i);
          setCur(i); onCard(i);
        }
      },
      { rootMargin: "-35% 0px -55% 0px" },
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  const go = (i: number) => refs.current[i]?.scrollIntoView({ behavior: "smooth", block: "start" });

  // Sources cited on the current card (or the answer being shown)
  const cardPassages = useCallback((c: Card | undefined) => {
    if (!c) return [] as string[];
    return [...c.lede_passage_ids, ...c.points.flatMap((p) => p.passage_ids)];
  }, []);
  const visiblePassageIds = answer?.data ? answer.data.points.flatMap((p) => p.passage_ids) : cardPassages(path.cards[cur]);
  const visibleSources = [...new Set(visiblePassageIds.map((id) => passById.get(id)?.sourceId).filter(Boolean) as string[])]
    .map((id) => srcById.get(id)!).filter(Boolean);

  const pick = (pid: string) => { setSel(pid); if (window.matchMedia("(max-width: 800px)").matches) setSheet(true); };

  // Tiny superscript numbers after a sentence; tapping one shows the exact passage it relies on.
  const Cites = ({ ids }: { ids: string[] }) => {
    const bySource = new Map<string, string>();
    ids.forEach((pid) => { const s = passById.get(pid)?.sourceId; if (s && !bySource.has(s)) bySource.set(s, pid); });
    return (
      <>
        {[...bySource.entries()].map(([sid, pid]) => {
          const s = srcById.get(sid)!;
          return (
            <button key={sid} type="button" className={`sup${sel && passById.get(sel)?.sourceId === sid && ids.includes(sel) ? " sel" : ""}`}
              onClick={() => pick(pid)} title={`${s.label}: ${s.title}. Show the passage.`} aria-label={`Source ${srcIndex.get(sid)}: ${s.label}`}>
              {srcIndex.get(sid)}
            </button>
          );
        })}
      </>
    );
  };
  // Sources used on one card, listed at its end.
  const CardSources = ({ c }: { c: Card }) => {
    const ids = [...c.lede_passage_ids, ...c.points.flatMap((p) => p.passage_ids)];
    const srcs = [...new Set(ids.map((id) => passById.get(id)?.sourceId).filter(Boolean) as string[])].map((id) => srcById.get(id)!);
    if (!srcs.length) return null;
    return (
      <p className="cardsrc">
        Sources:{" "}
        {srcs.map((s, i) => (
          <span key={s.id}>{i > 0 && " · "}<a href={s.url} target="_blank" rel="noopener noreferrer">{srcIndex.get(s.id)} {s.label}</a>{s.tier === 1 ? " (company)" : s.tier === 3 ? " (web)" : s.independent ? " (independent)" : ""}</span>
        ))}
      </p>
    );
  };
  const PointLi = ({ p }: { p: Point }) => (
    <li>
      <span>{p.text}<Cites ids={p.passage_ids} />{p.synthesis && <span className="tag">our take</span>}</span>
    </li>
  );

  async function askFollowup(q: string) {
    const text = q.trim();
    if (text.length < 3) return;
    setInput(""); setSel(null);
    setAnswer({ card: cur, q: text, loading: true });
    try {
      const r = await fetch("/api/followup", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ pathId: path.id, cardIndex: Math.min(cur, path.cards.length - 1), question: text, level }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setAnswer({ card: cur, q: text, loading: false, data: d });
    } catch (e) {
      setAnswer({ card: cur, q: text, loading: false, error: e instanceof Error ? e.message : "Couldn't answer that." });
    }
  }

  async function sendFeedback(rating: string) {
    setFb(rating);
    await fetch("/api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pathId: path.id, rating }) }).catch(() => {});
  }

  const sourcesPanel = (
    <section className="sourcepanel" aria-label="Sources">
      <div className="section-head"><h2>Sources {answer?.data ? "for this answer" : `for card ${Math.min(cur, path.cards.length - 1) + 1}`}</h2><span className="spacer" />
        {sheet && <button className="btn ghost" type="button" onClick={() => setSheet(false)}>Close</button>}</div>
      {sel && passById.get(sel) && (
        <div className="src">
          <p className="label">Passage {sel} · the exact text this claim relies on</p>
          <p className="quote">{passById.get(sel)!.text}</p>
        </div>
      )}
      {(visibleSources.length ? visibleSources : path.sources).map((s: Source) => (
        <div className="src" key={s.id}>
          <a href={s.url} target="_blank" rel="noopener noreferrer">{srcIndex.get(s.id)}. {s.title}</a>
          <span className="info">
            <span className={`tier t${s.tier}`}>{s.tier === 1 ? "Primary" : s.tier === 3 ? "Web" : s.independent ? "Independent" : "Coverage"}</span>
            <span>{s.label}</span>{s.publishedDate && <span>{s.publishedDate.slice(0, 10)}</span>}
          </span>
        </div>
      ))}
      <p className="note">Primary = the company&apos;s own announcement or docs. {path.sources.length} sources in this path.</p>
    </section>
  );

  if (path.status === "insufficient_sources" && !path.cards.length) {
    return (
      <main className="loading gut">
        <p className="label">No path this time</p>
        <h1>Huginn couldn&apos;t find enough trusted sources to answer this.</h1>
        <p className="note">It only uses company announcements, docs and a short list of trusted outlets, and it won&apos;t guess. Try naming the company or product, or ask about something from the last few months.</p>
        <div><button className="btn main" type="button" onClick={() => history.back()}>Ask something else</button></div>
      </main>
    );
  }

  const answerBox = answer && (
          <section className="answer" aria-live="polite" ref={answerRef}>
            <p className="label">About card {Math.min(answer.card, path.cards.length - 1) + 1}</p>
            <h3>{answer.q}</h3>
            {answer.loading && <p className="note">Looking through this path&apos;s sources…</p>}
            {answer.error && <p className="note">{answer.error}</p>}
            {answer.data && answer.data.can_answer && <ul className="pts">{answer.data.points.map((p, k) => <PointLi key={k} p={p} />)}</ul>}
            {answer.data && !answer.data.can_answer && (
              <>
                <p>This path&apos;s sources don&apos;t answer that, and Huginn won&apos;t guess.</p>
                <div><button className="btn" type="button" onClick={() => onAsk(answer.q)}>Build a new path for this question</button></div>
              </>
            )}
            <div><button className="btn ghost" type="button" onClick={() => { const c = answer.card; setAnswer(null); go(c); }}>← Back to card {Math.min(answer.card, path.cards.length - 1) + 1}</button></div>
          </section>
  );

  const suggestions = cur < path.cards.length ? path.cards[cur].suggested_questions : [];

  return (
    <main className="reader gut">
      <nav className="rail" aria-label="Cards in this path">
        <p className="label" style={{ padding: "0 10px 6px" }}>{total} cards</p>
        {path.cards.map((c, i) => (
          <button key={i} type="button" className={i === cur ? "on" : ""} onClick={() => go(i)}>
            <span className="n">{i + 1}</span>{c.heading}
          </button>
        ))}
        <button type="button" className={cur === path.cards.length ? "on" : ""} onClick={() => go(path.cards.length)}>
          <span className="n">{total}</span>You&apos;re caught up
        </button>
      </nav>

      <div className="center">
        <div>
          <p className="qline">You asked: <b>{path.question}</b></p>
          <h1 className="pathtitle">{path.title}</h1>
          {path.meta.focus && <p className="note">Focused on: {path.meta.focus}</p>}
          {path.meta.skipped && path.meta.skipped.length > 0 && (
            <div className="skipped">
              <span className="note">Also happened, not covered here:</span>
              {path.meta.skipped.map((x) => <button key={x} type="button" className="chip" onClick={() => onAsk(`What is ${x}?`)}>{x}</button>)}
            </div>
          )}
          {path.status === "insufficient_sources" && <div className="banner">The sources only partly cover this question, so this path is shorter than usual.</div>}
        </div>
        <div className="feed">
          {path.cards.map((c, i) => (
            <article key={i} ref={(el) => { refs.current[i] = el; }} data-i={i} className={`card${i === cur ? " on" : ""}`} aria-label={`Card ${i + 1}: ${c.heading}`}>
              <div className="eyebrow">
                <span className="n">{i + 1}/{total}</span><span>{c.heading}</span>
                {c.disagreement && <span className="tag warn">Sources disagree</span>}
              </div>
              <h2 className="lede">{c.lede}<Cites ids={c.lede_passage_ids} /></h2>
              {c.points.length > 0 && <ul className="pts">{c.points.map((p, k) => <PointLi key={k} p={p} />)}</ul>}
              {c.kind === "still_unclear" && path.conflicts.length > 0 && path.conflicts.map((cf, k) => (
                <div className="conf" key={k}>
                  <p className="label">Where sources disagree: {cf.topic}</p>
                  {cf.claims.map((cl, j) => <div key={j}>{cl.text}<Cites ids={cl.passage_ids} /></div>)}
                  <p className="note">{cf.handling === "primary_source_wins" ? "For facts the company controls, Huginn goes with the company's own source." : "Huginn shows both instead of picking one."}</p>
                </div>
              ))}
              <CardSources c={c} />
            </article>
          )).flatMap((el, i) => (answer && answer.card === i ? [el, <div key={"a" + i}>{answerBox}</div>] : [el]))}
          <article ref={(el) => { refs.current[path.cards.length] = el; }} data-i={path.cards.length} className={`card${cur === path.cards.length ? " on" : ""}`}>
            <div className="eyebrow"><span className="n">{total}/{total}</span><span>You&apos;re caught up</span></div>
            <h2 className="lede">Three things to remember</h2>
            <ol className="recap">{path.recap.map((r, i) => <li key={i}>{r}</li>)}</ol>
            <p className="label">Did this get you up to speed?</p>
            <div className="sugg">
              {(["yes", "partly", "no"] as const).map((r) => (
                <button key={r} type="button" className={`btn${fb === r ? " main" : ""}`} onClick={() => sendFeedback(r)} disabled={!!fb}>
                  {r === "yes" ? "Yes" : r === "partly" ? "Partly" : "No"}
                </button>
              ))}
            </div>
            {fb && <p className="note">Thanks. This feeds Huginn&apos;s quality log.</p>}
            <div className="meta">
              <span>{path.sources.length} sources ({path.sources.filter((s) => s.tier === 1).length} primary)</span>
              <span>{path.meta.checkedClaims} claims checked · {path.meta.removedClaims} removed</span>
              <span>{path.meta.model}</span>
              <span>${path.meta.costUsd.toFixed(4)}</span>
              <span>{Math.round(path.meta.ms / 1000)}s{path.meta.cached ? " · served from cache" : ""}</span>
              {local && path.meta.runId && <a href={`/admin/runs/${path.meta.runId}`}>See how this path was built →</a>}
            </div>
          </article>
          {answer && answer.card >= path.cards.length && answerBox}
        </div>


        <div className="dock">
          {suggestions.length > 0 && (
            <div className="sugg" aria-label="Suggested questions about this card">
              {suggestions.map((s) => <button key={s} type="button" className="chip" onClick={() => askFollowup(s)}>{s}</button>)}
            </div>
          )}
          <form className="chat" onSubmit={(e) => { e.preventDefault(); askFollowup(input); }}>
            <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={`Ask about card ${Math.min(cur, path.cards.length - 1) + 1}…`} aria-label="Ask about this card" maxLength={300} />
            <button className="btn ghost mobile-only" type="button" onClick={() => setSheet(true)}>Sources</button>
            <button className="btn main" type="submit">Ask</button>
          </form>
        </div>
      </div>

      <div className="sidecol">{sourcesPanel}</div>
      {sheet && <div className="sheet" onClick={(e) => { if (e.target === e.currentTarget) setSheet(false); }}>{sourcesPanel}</div>}
    </main>
  );
}
