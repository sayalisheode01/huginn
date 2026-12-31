> Snapshot from early December 2026, kept for history. For current decisions and results, see the [case study](https://sayalisheode01.github.io/huginn/) and the README.

# Decisions Log

Evidence, assumptions, proposals and agreed decisions are kept separate on purpose.

## Agreed
- **Goal:** a portfolio piece showing an end-to-end AI product built by a PM. Techniques (RAG, agents, MCP, evals) are used only where they improve the experience.
- **Scope:** portfolio, not a business. A public playground anyone can try, plus ~5 real testers for genuine feedback.
- **Free-first:** everything free where possible. The only unavoidable cost is model API usage, kept low with a cheap default model, caching and limits.
- **Name:** Huginn ("HOO-gin"), Odin's raven "Thought," who reports back what happened. "Muninn" (Memory) is reserved for later retention features. Card-writing rule: lede first.
- **Core job:** "Something just happened and I need to get up to speed fast." A learning tool, not a news feed.
- **Promise (v1):** understand fast. Retention (quizzes, spaced repetition, saved library) deferred to Muninn.
- **Domain (v1):** AI developments for PMs.
- **Content source:** live web, restricted to vetted sources, with a citation for every claim.
- **"Just happened" + personalization:** recent topics on home, with settings for companies, kinds of news, sources, time window and level. Each topic shows why it's listed.
- **Format (2 Dec):** a website, not a phone app. Laptop-first because hiring managers will mostly open it on a laptop; still works on phones.
- **Hosting order (2 Dec):** build and test on the founder's own laptop first, then deploy once to Vercel (free Hobby plan) when finished.
- **Model choice (2 Dec):** compare Claude Haiku 5.5 and Sonnet 5.5 on the same golden questions before choosing the writer model. Haiku is the default until then.
- **MCP in v1 (2 Dec):** Huginn runs as an MCP server so Claude Desktop can call it.
- **Build order:** v1 Huginn. Then an API change watcher reusing the same retrieve → combine → cite engine. Muninn after that.

## Quality design (2 Dec)
- **Source vetting in code, not left to the model.** Tier 1 = company announcements, docs, model cards. Tier 2 = a short list of trusted outlets and independent evaluators. Everything else is excluded.
- **Human approval for new sources.** Unknown sites go to a review queue and only count after approval.
- **Primary first.** Company sources get their own search and a ranking boost; for facts a company controls (prices, dates, features), the writer must cite a Tier 1 passage when one exists.
- **Conflicts are shown, not resolved silently.** Both claims appear with their sources; company sources win only for facts the company controls; benchmark numbers are labeled self-reported or independent.
- **Hallucination defense in layers:** grounding (passages only), code checks (citations exist, numbers appear in the cited passage), a verification pass (second model call; unsupported claims removed), "can't answer" instead of guessing, and visible sources.
- **Trade-off:** the verification pass roughly doubles model calls per path. Evals will show whether it's worth it (it can be turned off with `HUGINN_VERIFY=off`).

## Technical choices (2 Dec, made by Claude as routine)
- **Next.js** for the app (same code runs locally and on Vercel).
- **Node's built-in SQLite** for local logs: no install step. A hosted database is needed for Vercel.
- **Exa** for search: free tier, returns full page text so Huginn controls passages, ranking and citations. Chosen over Claude's built-in web search ($10 per 1,000 searches) for cost and because owning retrieval is the RAG skill to show. The built-in search is kept as an eval baseline.
- **BM25 keyword ranking** for passages and follow-ups, rather than embeddings. Cheaper, no extra service. Whether embeddings improve answers is an eval question for later.
- **"Just happened" uses Exa search on company domains** instead of RSS feeds, because not every company publishes a feed.
- **Structured outputs** (JSON schema) for every model call, so code can check citations.
- **Prices used for cost tracking** (per million tokens, Anthropic pricing page, 2 Dec 2026): Haiku 5.5 $0.10 in / $0.50 out (higher above 100k-token prompts); Sonnet 5.5 $2 / $10.

## Rejected
- "Next" buttons and a sideways "go deeper" swipe (prototype).
- Generated video reels (cost, latency, citation accuracy).
- Gemini free tier (free-tier content is used to improve Google's products).
- Brave Search (now requires a card).
- Hosting on the laptop for the public link (only works while the laptop is on).
- GitHub Pages alone (can't keep API keys secret).

## Open
- First live run, real cost and quality numbers.
- Writer model, after evals.
- Whether to keep the verification pass, after evals.
- Hosted database choice for Vercel.
- Success measures for testers.

## Evidence vs. assumptions
- **Evidence:** founder's own experience (n=1). Competitor desk research. Prototype finding: only 3 of 19 hand-found sources were primary.
- **Assumption:** a structured, cited path beats one long chat answer for fast catch-up. Untested.
- **Assumption:** users want a personalized "Just happened" list. Untested.
- **Assumption:** Haiku 5.5 is good enough to write accurate, cited paths. To be tested with evals.
