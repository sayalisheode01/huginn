# Decisions Log

Evidence, assumptions, proposals and agreed decisions are kept separate on purpose.

## Agreed
- **Goal:** a portfolio piece showing an end-to-end AI product built by a PM. Techniques (RAG, agents, MCP, evals) are used only where they improve the experience.
- **Scope:** portfolio, not a business. No growth or monetization work. A public playground anyone can try, plus ~5 real testers for genuine feedback.
- **Free-first:** keep everything free where possible. The only unavoidable cost is model API usage, kept near $0 with a cheap model, caching and caps.
- **Name:** Huginn ("HOO-gin"), Odin's raven "Thought," who reports back what happened. "Muninn" (Memory) is reserved for later retention features. Card-writing rule: lede first (key point leads each card). Known overlap with an open-source tool named Huginn; acceptable for a portfolio project.
- **Core job:** "Something just happened and I need to get up to speed fast."
- **Framing:** a learning tool to understand and get up to speed. Not a news feed, not a communication tool.
- **Promise (v1):** understand fast. Retention (quizzes, spaced repetition, saved library) is deferred to Muninn.
- **Domain (v1):** AI developments for PMs. Could extend to any topic later.
- **Content source:** live web, restricted to validated sources, with a citation for every claim. No user uploads in v1.
- **Learner level:** a setting; default mid-level PM.
- **"Just happened" + personalization:** personalized list of recent topics on home, with settings for companies, kinds of news, sources, time window and level. Each topic shows why it's listed. Caution: this is a second pipeline; keep it a short list of entry points, not an endless feed.
- **Build order:** v1 Huginn. Then an API change watcher reusing the same retrieve → combine → cite engine. Muninn after that.

## Interaction design (prototype)
- Home is the ask screen, not a marketing page. The pitch lives in the portfolio case study.
- One gesture: vertical swipe through a finite path of 6–8 cards plus "You're caught up."
- One way to go deeper: a chat dock with suggested questions per card. Answers stay scoped to the current card and short.
- **Rejected:** "Next" buttons (swipe is learned behavior) and a sideways "go deeper" swipe (not discoverable, duplicated the chat).
- **Rejected:** reel-style generated video (cost, latency, citation accuracy).

## History and privacy (built in prototype; confirm on review)
- System logs from day one: question, sources, cards, cost, latency, feedback. Needed for evals and the case study.
- User-facing: a small per-device "Recent" list with resume and clear.
- No accounts in v1; anonymous IDs. Testers are told questions are logged. No names or emails.

## Proposed (not yet agreed)
- **Stack:** GitHub (code, evals and scheduled jobs on Actions); Vercel free plan (hosting, keeps keys server-side; GitHub Pages alone can't hide an API key); free Postgres tier for logs.
- **Model:** Claude Haiku 5.5 by default ($0.10 / $0.50 per million input/output tokens for prompts up to 100k tokens, per launch coverage). Estimated ~$0.005 per path. Upgrade only the writing step if evals show Haiku isn't accurate enough.
- **Retrieval:** build our own pipeline on a free search API (Exa: SOC 2 Type II; zero data retention only on paid plans). Chosen over Claude's built-in web search ($10 per 1,000 searches, ~$0.04–0.06 per path estimated) for cost and because owning retrieval shows real RAG skill. Built-in search used as a benchmark in evals.
- **Rejected:** Gemini free tier, because free-tier content is used to improve Google's products (tester privacy). Brave Search, which now requires a card.
- **Topic ranking:** filter by settings, then score importance + freshness + source tier (company above coverage). Company comes from the source domain; Claude labels only kind and importance, and labeling accuracy is an eval.
- **Guardrails:** cache "Just happened" paths daily for everyone; rate-limit custom questions; global daily cap; low spend limits; Batch API for evals; demo mode when the budget runs out.
- **Security:** keys only in Vercel env vars and GitHub Actions secrets; secret scanning with push protection; one key per service; Claude rewrites questions into short search queries before they reach the search provider.

## Open
- MVP scope and success measures.
- Golden question set (start with 5, grow to ~20).

## Evidence vs. assumptions
- **Evidence:** founder's own experience (n=1). Competitor desk research: Perplexity Pages, ScrollEd, FlashFeed and AI tutor modes are closest.
- **Assumption:** a structured, multi-source, cited path beats one long chat answer for fast catch-up. Untested.
- **Assumption:** users want a personalized "Just happened" list. Untested.
- **Assumption:** Haiku 5.5 is good enough to write accurate, cited paths. To be tested with evals.

## Trade-off noted
- v1 has the stronger demo but weaker evidence, and MCP and approvals fit it weakly. Those get shown in the API change watcher.
